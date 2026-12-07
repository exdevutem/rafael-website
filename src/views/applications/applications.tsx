'use client';
import { loadNavigationPage } from './applicationNavigation';
import VotingResults from './votingResults';
import ApplicationActions from './applicationActions';
import { useSession } from '@/shared/auth/session';
import { useCallback, useRef, useState } from 'react';
import { getApplications, getPeriods } from '@/shared/services/contentService';
import { useResource } from '@/shared/hooks/useResource';
import { dateLabel } from '@/shared/constants/content';
import {
  Badge,
  Empty,
  Modal,
  Notice,
  PageHeader,
  ResourceState,
} from '@/shared/components/ui/ui';
import type { Application, Period } from '@/shared/types/content';
import PeriodForm from './periodForm';
export default function Applications() {
  const { can } = useSession();
  return can('applications.read') ? (
    <ApplicationManagement />
  ) : (
    <VotingResults />
  );
}
function ApplicationManagement() {
  const { can } = useSession();
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [state, setState] = useState(''),
    [period, setPeriod] = useState(''),
    [myVote, setMyVote] = useState('');
  const [limit, setLimit] = useState(10),
    [offset, setOffset] = useState(0);
  const loader = useCallback(
    (signal: AbortSignal) =>
      getApplications(signal, limit, offset, state, period, search, myVote),
    [limit, offset, state, period, search, myVote],
  );
  const resource = useResource(loader),
    periods = useResource(getPeriods);
  const [selected, setSelected] = useState<Application | null>(null);
  const [form, setForm] = useState<{ period?: Period } | null>(null);
  const [success, setSuccess] = useState('');
  const entries = resource.data?.postulaciones ?? [];
  const [navigation, setNavigation] = useState<{
    items: Application[];
    offset: number;
    hasMore: boolean;
  }>({ items: [], offset: 0, hasMore: false });
  const [navigating, setNavigating] = useState(false);
  const [navigationError, setNavigationError] = useState('');
  const navigationLock = useRef(false);
  const detail = useRef<HTMLDivElement>(null);
  const selectedIndex = navigation.items.findIndex(
    (item) => item.id === selected?.id,
  );
  function canLeave() {
    if (navigationLock.current) return false;
    if (detail.current?.querySelector('form[aria-busy="true"]')) {
      setNavigationError('Espera a que termine de guardarse la operación.');
      return false;
    }
    return (
      !detail.current?.querySelector('form[data-dirty="true"]') ||
      window.confirm(
        'Tienes cambios sin guardar. ¿Quieres descartarlos y continuar?',
      )
    );
  }
  async function navigate(direction: -1 | 1) {
    if (!canLeave()) return;
    setNavigationError('');
    const adjacent = navigation.items[selectedIndex + direction];
    if (adjacent) {
      setSelected(adjacent);
      detail.current?.closest('.rf-modal-carousel-panel')?.scrollTo({ top: 0 });
      return;
    }
    navigationLock.current = true;
    setNavigating(true);
    try {
      const remaining = navigation.items.filter(
        (item) => myVote !== 'sin_votar' || !item.mi_voto_emitido,
      ).length;
      const page = await loadNavigationPage(
        direction,
        { ...navigation, remaining },
        limit,
        (pageOffset) =>
          getApplications(
            undefined,
            limit,
            pageOffset,
            state,
            period,
            search,
            myVote,
          ),
      );
      if (!page.postulaciones.length) {
        setNavigationError('No hay más postulaciones con estos filtros.');
        return;
      }
      setNavigation({
        items: page.postulaciones,
        offset: page.offset,
        hasMore: page.hasMore,
      });
      setSelected(
        direction === 1 ? page.postulaciones[0] : page.postulaciones.at(-1)!,
      );
      setOffset(page.offset);
      detail.current?.closest('.rf-modal-carousel-panel')?.scrollTo({ top: 0 });
    } catch (error) {
      setNavigationError(
        error instanceof Error
          ? error.message
          : 'No pudimos cargar la postulación.',
      );
    } finally {
      navigationLock.current = false;
      setNavigating(false);
    }
  }
  return (
    <>
      <PageHeader
        eyebrow="POSTULACIONES"
        title="Nuevas personas, nuevas ideas"
        description="Consulta las candidaturas y prepara las próximas convocatorias."
      >
        <button
          disabled={!can('application_periods.manage')}
          className="rf-button rf-primary"
          onClick={() => setForm({})}
        >
          + Nuevo período
        </button>
      </PageHeader>
      <Notice>
        Los votos y comentarios son visibles para los miembros. Resolver una
        candidatura cierra su votación.
      </Notice>
      {success && (
        <div className="rf-success" role="status">
          {success}
        </div>
      )}
      <section className="rf-panel rf-section-gap">
        <div className="rf-panel-heading">
          <h2>Períodos de postulación</h2>
        </div>
        <ResourceState {...periods} retry={periods.reload} />
        {periods.data &&
          (periods.data.length ? (
            <div className="rf-table-wrap">
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Período</th>
                    <th>Recepción</th>
                    <th>Cierre de votos</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {periods.data.map((item) => (
                    <tr key={item.id}>
                      <td>{item.nombre_periodo}</td>
                      <td>
                        {dateLabel(item.fecha_apertura)} —{' '}
                        {dateLabel(item.fecha_cierre)}
                      </td>
                      <td>{dateLabel(item.fecha_cierre_votacion)}</td>
                      <td>
                        {item.estado_periodo === 'creado'
                          ? 'Programado'
                          : item.estado_periodo}
                      </td>
                      <td>
                        <button
                          disabled={!can('application_periods.manage')}
                          onClick={() => setForm({ period: item })}
                        >
                          Editar período
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Sin períodos">
              Programa una convocatoria para comenzar a recibir postulaciones.
            </Empty>
          ))}
      </section>
      <h2 className="rf-section-gap">Postulaciones recibidas</h2>
      <form
        className="rf-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setOffset(0);
          setSearch(query);
        }}
      >
        <input
          aria-label="Buscar postulación"
          placeholder="Buscar por nombre o correo…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Filtrar por estado"
          value={state}
          onChange={(e) => {
            setOffset(0);
            setState(e.target.value);
          }}
        >
          <option value="">Todos los estados</option>
          {['pendiente', 'aceptada', 'rechazada', 'retirada'].map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por período"
          value={period}
          onChange={(e) => {
            setOffset(0);
            setPeriod(e.target.value);
          }}
        >
          <option value="">Todos los períodos</option>
          {(periods.data ?? []).map((item) => (
            <option key={item.id} value={String(item.id)}>
              {item.nombre_periodo}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por mi voto"
          value={myVote}
          onChange={(e) => {
            setOffset(0);
            setMyVote(e.target.value);
          }}
        >
          <option value="">Mi voto: todos</option>
          <option value="sin_votar">Sin votar</option>
          <option value="votado">Votados</option>
        </select>
        <button className="rf-button" type="submit">
          Buscar
        </button>
      </form>
      <ResourceState {...resource} retry={resource.reload} />
      {!resource.loading &&
        !resource.error &&
        (entries.length ? (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Postulante</th>
                  <th>Carrera</th>
                  <th>Período</th>
                  <th>Recibida</th>
                  <th>Estado</th>
                  <th>Mi voto</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <button
                        onClick={() => {
                          setSelected(p);
                          setNavigation({
                            items: entries,
                            offset,
                            hasMore: resource.data?.hasMore ?? false,
                          });
                          setNavigationError('');
                        }}
                      >
                        {p.nombre_completo}
                      </button>
                      <small>{p.correo_institucional}</small>
                    </td>
                    <td>{p.carrera}</td>
                    <td>#{p.periodo_id}</td>
                    <td>{dateLabel(p.created_at)}</td>
                    <td>
                      <Badge value={p.estado_postulacion} />
                    </td>
                    <td>
                      <span className="rf-badge">
                        {p.mi_voto_emitido === undefined
                          ? 'No disponible'
                          : p.mi_voto_emitido
                            ? '✓ Votado'
                            : 'Sin votar'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Sin postulaciones para mostrar">
            Las candidaturas recibidas aparecerán aquí. Si aplicaste filtros,
            prueba ajustarlos.
          </Empty>
        ))}
      <div className="rf-toolbar rf-section-gap">
        <label className="rf-check">
          Por página{' '}
          <select
            aria-label="Postulaciones por página"
            value={limit}
            onChange={(e) => {
              setOffset(0);
              setLimit(Number(e.target.value));
            }}
          >
            {[10, 30, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <span className="rf-count">
          {resource.data
            ? resource.data.totalPostulaciones === 0
              ? '0 resultados'
              : entries.length === 0
                ? `Sin registros en esta página · ${resource.data.totalPostulaciones} resultados`
                : offset +
                  1 +
                  '–' +
                  (offset + entries.length) +
                  ' de ' +
                  resource.data.totalPostulaciones
            : resource.error
              ? 'Consulta no disponible'
              : 'Cargando…'}
        </span>
        <button
          className="rf-button"
          disabled={offset === 0 || resource.loading}
          onClick={() => setOffset(Math.max(0, offset - limit))}
        >
          Anterior
        </button>
        <button
          className="rf-button"
          disabled={!resource.data?.hasMore || resource.loading}
          onClick={() => setOffset(offset + limit)}
        >
          Siguiente
        </button>
      </div>
      {selected && (
        <Modal
          title={selected.nombre_completo}
          onClose={() => {
            if (canLeave()) setSelected(null);
          }}
          navigation={
            <nav
              className="rf-application-nav"
              aria-label="Navegar postulaciones"
            >
              <button
                type="button"
                className="rf-carousel-arrow rf-carousel-previous"
                aria-label="Postulación anterior"
                title="Postulación anterior"
                disabled={navigating}
                onClick={() => void navigate(-1)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <polyline points="15 6 9 12 15 18" />
                </svg>
              </button>
              <button
                type="button"
                className="rf-carousel-arrow rf-carousel-next"
                aria-label="Postulación siguiente"
                title="Postulación siguiente"
                disabled={navigating}
                onClick={() => void navigate(1)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <polyline points="9 6 15 12 9 18" />
                </svg>
              </button>
            </nav>
          }
        >
          {navigating && <p role="status">Cargando postulación…</p>}
          {navigationError && (
            <p className="rf-error" role="alert">
              {navigationError}
            </p>
          )}
          <div
            key={selected.id}
            ref={detail}
            onChangeCapture={(event) => {
              const form = (event.target as HTMLElement).closest('form');
              if (form) form.dataset.dirty = 'true';
            }}
          >
            <Badge value={selected.estado_postulacion} />
            <dl className="rf-details">
              <div>
                <dt>Correo institucional</dt>
                <dd>{selected.correo_institucional}</dd>
              </div>
              <div>
                <dt>Carrera</dt>
                <dd>{selected.carrera}</dd>
              </div>
              <div>
                <dt>Campus</dt>
                <dd>{selected.campus || 'Sin información'}</dd>
              </div>
              <div>
                <dt>Edad</dt>
                <dd>{selected.edad ?? 'Sin información'}</dd>
              </div>
              <div>
                <dt>Año de ingreso</dt>
                <dd>{selected.anio_ingreso ?? 'Sin información'}</dd>
              </div>
              <div>
                <dt>Áreas de interés</dt>
                <dd>
                  {[
                    selected.area_interes1,
                    selected.area_interes2,
                    selected.area_interes3,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </dd>
              </div>
            </dl>
            {[
              ['Motivación', selected.motivo_postulacion],
              ['Idea de proyecto', selected.proyecto_idea],
              ['Presentación', selected.pitch],
            ].map(([label, value]) => (
              <section key={label}>
                <h3>{label}</h3>
                <p className="rf-prose">{value || 'Sin información.'}</p>
              </section>
            ))}
            <ApplicationActions
              application={selected}
              onVoteSaved={() => {
                setNavigation((previous) => ({
                  ...previous,
                  items: previous.items.map((item) =>
                    item.id === selected.id
                      ? { ...item, mi_voto_emitido: true }
                      : item,
                  ),
                }));
                resource.reload();
              }}
              onChanged={() => {
                setSelected(null);
                resource.reload();
              }}
            />
          </div>
        </Modal>
      )}
      {form && (
        <PeriodForm
          period={form.period}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            setSuccess('Período guardado correctamente.');
            periods.reload();
            resource.reload();
          }}
        />
      )}
    </>
  );
}
