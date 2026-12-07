import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('initial 401 finishes loading even when invalidation supersedes refresh', async () => {
  const states = [];
  const effects = [];
  const browser = new EventTarget();
  browser.location = { search: '' };
  const previousWindow = global.window;
  const previousDocument = global.document;
  global.window = browser;
  global.document = new EventTarget();
  const { HttpError, authFailure } = load('src/shared/services/authService.ts', {});
  const { SessionProvider } = load('src/shared/auth/session.tsx', {
    react: {
      createContext: () => ({}),
      useContext: () => ({}),
      useRef: () => ({ current: 0 }),
      useCallback: (fn) => fn,
      useState: (initial) => {
        const index = states.push(initial) - 1;
        return [initial, (value) => { states[index] = value; }];
      },
      useEffect: (fn) => effects.push(fn),
    },
    'next/link': { __esModule: true, default: () => null },
    'next/navigation': { usePathname: () => '/' },
    '@/shared/services/authService': {
      AUTH_URL: '', HttpError,
      authRequest: async () => {
        await Promise.resolve();
        authFailure(401, 'SESSION_REQUIRED');
        throw new HttpError(401, 'SESSION_REQUIRED', 'No session');
      },
    },
  });
  const cleanups = [];
  try {
    SessionProvider({ children: null });
    effects.forEach((effect) => cleanups.push(effect()));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(states[0], null);
    assert.equal(states[1], false, 'login must become available after a 401');
    assert.ok(states[2].includes('Vuelve a ingresar'));
  } finally {
    cleanups.forEach((cleanup) => cleanup?.());
    global.window = previousWindow;
    global.document = previousDocument;
  }
});

function load(file, mocks) {
  const filename = path.resolve(file);
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const testModule = { exports: {} };
  const realRequire = createRequire(filename);
  const requireMock = (name) => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    if (name.endsWith('.css')) return {};
    return realRequire(name);
  };
  vm.runInThisContext(`(function(require,module,exports){${source}\n})`, { filename })(requireMock, testModule, testModule.exports);
  return testModule.exports;
}

test('disabled resource does not run its loader or expose previous data', () => {
  const effects = [];
  const { useResource } = load('src/shared/hooks/useResource.ts', {
    react: {
      useState: (initial) => [initial, () => {}],
      useCallback: (fn) => fn,
      useEffect: (fn) => effects.push(fn),
    },
  });
  const resource = useResource(() => assert.fail('must not query administrative API'), false);
  effects.forEach((fn) => fn());
  assert.equal(resource.data, null);
  assert.equal(resource.loading, false);
});

const Link = ({ href, children }) => React.createElement('a', { href }, children);
const Panel = ({ children, title }) => React.createElement('section', null, title, children);
const ui = { PageHeader: Panel, ResourceState: () => null, Empty: Panel, Field: Panel };

for (const [administrator, previous, allowed] of [
  [false, null, false], [false, 'trainee', false], [true, null, true],
]) {
  test(`member form limits representative option: administrator=${administrator}, previous=${previous}`, () => {
    const { default: Form } = load('src/shared/components/createForms/memberForm.tsx', {
      '@/shared/auth/session': { useSession: () => ({ can: () => true, session: { roles: administrator ? ['administrador_rafael'] : ['representante_rafael'] } }) },
      '@/shared/components/ui/ui': { ...ui, Modal: Panel, Notice: Panel },
      '@/shared/services/contentService': { getRoles: () => {}, getSpecialties: () => {}, saveMember: () => {} },
      '@/shared/hooks/useResource': { useResource: () => ({ data: null, loading: false }) },
      '@/shared/hooks/useSave': { useSave: () => ({ busy: false }) },
    });
    const html = renderToStaticMarkup(React.createElement(Form, { member: previous ? { rafael_access_level: previous } : undefined, onClose: () => {}, onSaved: () => {} }));
    assert.equal(html.includes('value="representante"'), allowed);
    assert.ok(html.includes('value="trainee"'));
    assert.ok(html.includes('value="miembro"'));
    assert.ok(html.includes('value="titulado"'));
    assert.ok(html.includes('name="memberType"'));
    assert.ok(!html.includes('name="accessLevel"'));
    assert.ok(!html.includes('Roles del club'));
    assert.ok(!html.includes('value="administrador_rafael"'));
  });
}
test('basic member reaches home without enabling administrative loaders or links', () => {
  const privateCalls = [];
  const getProjects = () => {}, getEvents = () => {};
  const canVisit = (href) => ['/', '/perfil/', '/postulaciones/'].includes(href);
  const { default: Home } = load('src/views/home/home.tsx', {
    '@/shared/services/api': { request: () => {} },
    '@/shared/auth/session': { useSession: () => ({ can: () => false }), canVisit },
    'next/link': { __esModule: true, default: Link },
    '@/shared/services/contentService': { getProjects, getEvents },
    '@/shared/hooks/useResource': { useResource: (loader, enabled = true) => {
      if (loader === getProjects || loader === getEvents) privateCalls.push(enabled);
      return { data: null, loading: false, error: null, reload: () => {} };
    } },
    '@/shared/constants/content': { projectStates: {}, dateLabel: () => '' },
    '@/shared/components/ui/ui': ui,
  });
  const html = renderToStaticMarkup(React.createElement(Home));
  assert.ok(html.includes('Bienvenido a Rafael'));
  assert.deepEqual(privateCalls, [false, false]);
  assert.ok(!html.includes('href="/proyectos/"'));
  assert.ok(!html.includes('href="/miembros/"'));
});

test('basic profile does not mount editor or query administrative specialties', () => {
  const { default: Profile } = load('src/views/profile/profile.tsx', {
    '@/shared/auth/session': { useSession: () => ({ can: () => false }) },
    '@/shared/hooks/useResource': { useResource: () => ({ data: { data: { nombre: 'Miembro', carrera: 'Carrera' } }, reload: () => {} }) },
    '@/shared/hooks/useSave': { useSave: () => assert.fail('editor should not mount') },
    '@/shared/services/api': { request: () => {} },
    '@/shared/services/contentService': { getSpecialties: () => assert.fail('must not request specialties') },
    '@/shared/components/ui/ui': ui,
  });
  const html = renderToStaticMarkup(React.createElement(Profile));
  assert.ok(html.includes('Miembro'));
  assert.ok(!html.includes('<form'));
});

test('403 permission or CSRF denial and 503 do not silently log out a valid session', () => {
  const { authFailure } = load('src/shared/services/authService.ts', {});
  let invalidations = 0;
  global.window = { dispatchEvent: () => invalidations++ };
  try {
    authFailure(403, 'PERMISSION_REQUIRED');
    authFailure(403, 'ACCESS_OR_CSRF_DENIED');
    authFailure(503, 'IAM_UNAVAILABLE');
    assert.equal(invalidations, 0);
    authFailure(401, 'SESSION_INVALID');
    assert.equal(invalidations, 1);
  } finally { delete global.window; }
});


test('session refresh preserves vote resource and draft; changed permissions or candidate reload it', () => {
  const callbacks = [];
  let cursor = 0;
  let allowed = true;
  const loaders = [];
  const { default: Actions } = load('src/views/applications/applicationActions.tsx', {
    react: {
      useCallback: (fn, deps) => {
        const index = cursor++;
        const previous = callbacks[index];
        if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i])))
          callbacks[index] = { fn, deps };
        return callbacks[index].fn;
      },
      useState: (value) => [value, () => {}],
      useRef: () => ({ current: null }),
    },
    '@/shared/auth/session': { useSession: () => ({ can: () => allowed }) },
    '@/shared/services/api': { request: () => {} },
    '@/shared/services/contentService': { getMembers: () => {} },
    '@/shared/hooks/useResource': { useResource: (loader) => {
      loaders.push(loader);
      return { data: null, loading: false };
    } },
    '@/shared/hooks/useSave': { useSave: () => ({ busy: false }) },
    '@/shared/components/ui/ui': ui,
  });
  const render = (id = '1') => {
    cursor = 0;
    Actions({ application: { id, estado_postulacion: 'pendiente' }, onChanged: () => {} });
    return loaders.at(-2);
  };
  const original = render();
  assert.equal(render(), original, 'unchanged permissions must not reset the vote resource on refresh');
  allowed = false;
  assert.notEqual(render(), original, 'revoked permissions must take effect');
  allowed = true;
  const restored = render();
  assert.notEqual(render('2'), restored, 'another candidate must load its own vote');
});


for (const failure of ['network', 503, 401, 403]) {
  test(`background session failure ${failure} preserves forms only for transient errors`, async () => {
    const states = [], refs = [], effects = [];
    let stateIndex = 0, refIndex = 0;
    const browser = new EventTarget();
    browser.location = { search: '' };
    const previousWindow = global.window, previousDocument = global.document;
    global.window = browser;
    global.document = new EventTarget();
    global.document.visibilityState = 'visible';
    const { HttpError } = load('src/shared/services/authService.ts', {});
    const session = { user: { id: '1' }, member: { id: '1' }, permissions: [], roles: [] };
    let rejectWith = null;
    const { SessionProvider } = load('src/shared/auth/session.tsx', {
      react: {
        createContext: () => ({ Provider: 'provider' }),
        useContext: () => ({}),
        useRef: (initial) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }),
        useCallback: (fn) => fn,
        useState: (initial) => {
          const index = stateIndex++;
          if (!(index in states)) states[index] = initial;
          return [states[index], (value) => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
        },
        useEffect: (fn) => effects.push(fn),
      },
      'next/link': { __esModule: true, default: () => null },
      'next/navigation': { usePathname: () => '/' },
      '@/shared/services/authService': {
        AUTH_URL: '', HttpError,
        authRequest: async () => {
          if (rejectWith) throw rejectWith;
          return session;
        },
      },
    });
    const draft = React.createElement('textarea', { defaultValue: 'Mi borrador' });
    const render = () => {
      stateIndex = 0; refIndex = 0;
      return SessionProvider({ children: draft });
    };
    let cleanup;
    try {
      render();
      cleanup = effects[0]();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(render().props.children[1], draft);
      rejectWith = failure === 'network' ? new TypeError('Failed to fetch') : new HttpError(failure, 'FAILURE', 'Failed');
      global.document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setImmediate(resolve));
      const transient = failure === 'network' || failure === 503;
      assert.equal(states[0], transient ? session : null);
      if (transient) {
        assert.equal(render().props.children[1], draft, 'same child position preserves mounted forms');
        assert.ok(states[2]);
        rejectWith = null;
        global.document.dispatchEvent(new Event('visibilitychange'));
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(states[2], '');
        assert.equal(render().props.children[1], draft);
      }
    } finally {
      cleanup?.();
      global.window = previousWindow;
      global.document = previousDocument;
    }
  });
}


test('application requests send the personal vote filter and preserve its flag', async () => {
  let requested;
  const { getApplications } = load('src/shared/services/contentService.ts', {
    './api': { request: async (url) => {
      requested = url;
      return { postulaciones: [{ id: '1', mi_voto_emitido: true }], totalPostulaciones: 1, hasMore: false };
    } },
  });
  const page = await getApplications(undefined, 30, 30, 'pendiente', '5', 'Ana', 'sin_votar');
  const params = new URLSearchParams(requested.split('?')[1]);
  assert.equal(params.get('mi_voto'), 'sin_votar');
  assert.equal(params.get('offset'), '30');
  assert.equal(params.get('periodo_id'), '5');
  assert.equal(page.postulaciones[0].mi_voto_emitido, true);
});

test('modal navigation changes candidate without closing and resets the candidate form key', async () => {
  const first = { id: '1', nombre_completo: 'Ana', estado_postulacion: 'pendiente' };
  const second = { id: '2', nombre_completo: 'Beto', estado_postulacion: 'pendiente' };
  const states = []; let cursor = 0;
  const { default: Applications } = load('src/views/applications/applications.tsx', {
    react: { useCallback: (fn) => fn, useRef: () => ({ current: null }), useState: (initial) => {
      const i = cursor++;
      if (!(i in states)) states[i] = i === 7 ? first : i === 10 ? { items: [first, second], offset: 0, hasMore: false } : initial;
      return [states[i], (value) => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
    } },
    './applicationNavigation': load('src/views/applications/applicationNavigation.ts', {}),
    './votingResults': { default: () => null }, './applicationActions': { default: () => null }, './periodForm': { default: () => null },
    '@/shared/auth/session': { useSession: () => ({ can: () => true }) },
    '@/shared/services/contentService': { getApplications: () => {}, getPeriods: () => {} },
    '@/shared/hooks/useResource': { useResource: () => ({ data: null, reload: () => {} }) },
    '@/shared/constants/content': { dateLabel: () => '' },
    '@/shared/components/ui/ui': { ...ui, Modal: Panel, Badge: Panel, Notice: Panel },
  });
  const render = () => { cursor = 0; const root = Applications(); return root.type(root.props); };
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    for (const child of React.Children.toArray(node.props?.children)) {
      const match = find(child, predicate); if (match) return match;
    }
    return null;
  }
  const tree = render();
  const nav = find(tree, (node) => !!node.props?.navigation).props.navigation;
  const buttons = React.Children.toArray(nav.props.children).filter((node) => node.type === 'button');
  assert.equal(buttons[0].props.disabled, false);
  assert.equal(buttons[1].props.disabled, false);
  buttons[1].props.onClick();
  assert.equal(states[7].id, '2');
  const next = render();
  assert.ok(find(next, (node) => node.type === 'div' && String(node.key).includes('2')));
});


for (const [direction, offset, hasMore, total, expected] of [
  [-1, 0, true, 23, [0, 20]], [1, 20, false, 23, [0]],
  [-1, 0, false, 1, [0]], [1, 0, false, 1, [0]],
  [1, 0, true, 23, [10]], [-1, 10, true, 23, [0]],
]) {
  test(`circular navigation ${direction} from ${offset}, total ${total}`, async () => {
    const { loadNavigationPage } = load('src/views/applications/applicationNavigation.ts', {});
    const calls = [];
    const page = await loadNavigationPage(direction, { offset, remaining: 10, hasMore }, 10, async (start) => {
      calls.push(start);
      return { offset: start, totalPostulaciones: total, postulaciones: [{ id: String(start) }] };
    });
    assert.deepEqual(calls, expected);
    assert.equal(page.offset, expected.at(-1));
  });
}

test('empty filtered results do not cause a navigation loop', async () => {
  const { loadNavigationPage } = load('src/views/applications/applicationNavigation.ts', {});
  const calls = [];
  const page = await loadNavigationPage(1, { offset: 10, remaining: 10, hasMore: true }, 10, async (offset) => {
    calls.push(offset); return { offset, totalPostulaciones: 0, postulaciones: [] };
  });
  assert.deepEqual(calls, [20, 0]);
  assert.deepEqual(page.postulaciones, []);
});
