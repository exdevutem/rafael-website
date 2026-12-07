import type { ApplicationPage } from '@/shared/types/content';

export async function loadNavigationPage(
  direction: -1 | 1,
  current: { offset: number; remaining: number; hasMore: boolean },
  limit: number,
  load: (offset: number) => Promise<ApplicationPage>,
) {
  if (direction === -1 && current.offset === 0) {
    const first = await load(0);
    const lastOffset =
      Math.floor(Math.max(0, first.totalPostulaciones - 1) / limit) * limit;
    return lastOffset === 0 ? first : load(lastOffset);
  }
  const offset =
    direction === 1
      ? current.hasMore
        ? current.offset + current.remaining
        : 0
      : Math.max(0, current.offset - limit);
  const page = await load(offset);
  return page.postulaciones.length || offset === 0 ? page : load(0);
}
