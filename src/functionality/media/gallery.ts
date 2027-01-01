import { onSignOut, requireToken } from '@/functionality/auth/session';
import { onProjectDeleted } from '@/functionality/project/projects';
import {
  itemViews as apiItemViews,
  retryDerive as apiRetryDerive,
  updateMedia as apiUpdateMedia,
  deleteMedia,
  getItem,
  listGallery,
  type MediaPatch,
  updateItemComment,
} from '@/integrations/api';
import { clearMediaGroup } from '@/integrations/files/media-cache';
import { type Analysis, type Item, itemDate } from '@/models';
import type { LabelId, ProjectId, ProjectItemId } from '@/types/id';

import { CACHE_TTL, cacheFresh, dropCached, readCached, writeCached } from '../cache';

export type GalleryState = {
  status: 'loading' | 'ready' | 'error';
  items: Item[];
  nextCursor: string | null;
  error: unknown;
};

const EMPTY: GalleryState = {
  status: 'loading',
  items: [],
  nextCursor: null,
  error: null,
};

type Stored = {
  items: Item[];
  nextCursor: string | null;
};

const states = new Map<ProjectId, GalleryState>();
const inFlight = new Map<ProjectId, Promise<void>>();
const cacheName = (projectId: ProjectId) => `gallery-${projectId}`;
const stamps = new Map<ProjectId, number>();

function reviveItem(item: Item): Item {
  return {
    ...item,
    createdAt: new Date(item.createdAt),
    media: {
      ...item.media,
      meta: {
        ...item.media.meta,
        at: item.media.meta.at ? new Date(item.media.meta.at) : null,
      },
    },
  };
}

function persist(projectId: ProjectId): void {
  const current = galleryState(projectId);
  if (current.status !== 'ready') return;
  writeCached(cacheName(projectId), {
    items: current.items,
    nextCursor: current.nextCursor,
  } satisfies Stored);
  stamps.set(projectId, Date.now());
}

function fresh(projectId: ProjectId): boolean {
  const at = stamps.get(projectId);
  if (at !== undefined) return cacheFresh(at, CACHE_TTL.gallery);
  const stored = readCached<Stored>(cacheName(projectId), CACHE_TTL.gallery);
  if (!stored) return false;
  stamps.set(projectId, stored.at);
  return stored.fresh;
}

export function hydrateGallery(projectId: ProjectId): void {
  const stored = readCached<Stored>(cacheName(projectId), CACHE_TTL.gallery);
  if (!stored || !Array.isArray(stored.value.items)) return;
  stamps.set(projectId, stored.at);
  emit(projectId, {
    status: 'ready',
    items: stored.value.items.map(reviveItem),
    nextCursor: stored.value.nextCursor,
    error: null,
  });
}
const itemLoads = new Map<string, Promise<Item>>();
const listeners = new Set<() => void>();

export const galleryState = (projectId: ProjectId | undefined): GalleryState =>
  projectId ? (states.get(projectId) ?? EMPTY) : EMPTY;

export const subscribeGallery = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(projectId: ProjectId, next: GalleryState): void {
  states.set(projectId, next);
  for (const listener of listeners) listener();
}

export function clearGalleries(): void {
  states.clear();
  stamps.clear();
  for (const listener of listeners) listener();
}

export function forgetGallery(projectId: ProjectId): void {
  clearMediaGroup(projectId);
  states.delete(projectId);
  stamps.delete(projectId);
  dropCached(cacheName(projectId));
  for (const listener of listeners) listener();
}

export function itemById(projectId: ProjectId, itemId: ProjectItemId): Item | undefined {
  return galleryState(projectId).items.find((item) => item.id === itemId);
}

/** Убирает кадр из списка без запроса к серверу: например, дубль уже удалён сервером. */
export function forgetItem(projectId: ProjectId, itemId: ProjectItemId): void {
  const current = galleryState(projectId);
  if (!current.items.some((item) => item.id === itemId)) return;
  emit(projectId, { ...current, items: current.items.filter((item) => item.id !== itemId) });
  persist(projectId);
}

export function setItemLabels(
  projectId: ProjectId,
  itemIds: ProjectItemId[],
  labelId: LabelId,
  on: boolean,
): void {
  const current = galleryState(projectId);
  if (current.items.length === 0) return;
  const ids = new Set(itemIds);
  const items = current.items.map((item) => {
    if (!ids.has(item.id)) return item;
    const labelIds = on
      ? [...new Set([...item.labelIds, labelId])]
      : item.labelIds.filter((id) => id !== labelId);
    return { ...item, labelIds };
  });
  emit(projectId, { ...current, items });
  persist(projectId);
}

export function setItemAnalyses(
  projectId: ProjectId,
  entries: readonly { itemId: ProjectItemId; analysis: Analysis | null }[],
): void {
  if (entries.length === 0) return;
  const current = galleryState(projectId);
  if (current.items.length === 0) return;
  const byId = new Map(entries.map((entry) => [entry.itemId, entry.analysis]));
  let changed = false;
  const items = current.items.map((item) => {
    if (!byId.has(item.id)) return item;
    const analysis = byId.get(item.id) ?? null;
    if (item.analysis === analysis) return item;
    changed = true;
    return { ...item, analysis };
  });
  if (!changed) return;
  emit(projectId, { ...current, items });
  persist(projectId);
}

/** Порядок сервера: дата съёмки по убыванию, при равных — по идентификатору по убыванию. */
export function compareItems(left: Item, right: Item): number {
  const delta = itemDate(right).getTime() - itemDate(left).getTime();
  if (delta !== 0) return delta;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

/** Свежие поля кадра без смены его даты: дата плитки не должна меняться на лету. */
function withKeptDate(previous: Item, next: Item, keepDate: boolean): Item {
  if (!keepDate) return next;
  const at = previous.media.meta.at;
  if (next.media.meta.at?.getTime() === at?.getTime()) return next;
  return { ...next, media: { ...next.media, meta: { ...next.media.meta, at } } };
}

function insertOrdered(items: Item[], item: Item): Item[] {
  const at = items.findIndex((candidate) => compareItems(candidate, item) > 0);
  if (at < 0) return [...items, item];
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/**
 * Вливает страницу сервера в уже показанный список: порядок и даты показанных плиток
 * остаются прежними, добавляются только новые кадры, пропавшие с сервера убираются.
 */
function mergePage(existing: Item[], page: Item[], complete: boolean): Item[] {
  if (existing.length === 0) return [...page];
  const fresh = new Map(page.map((item) => [item.id, item] as const));
  const tail = complete ? undefined : page.at(-1);
  const kept: Item[] = [];
  const present = new Set<string>();
  for (const item of existing) {
    present.add(item.id);
    const next = fresh.get(item.id);
    if (next) {
      kept.push(withKeptDate(item, next, true));
      continue;
    }
    // Страница идёт от новых к старым: кадр новее её хвоста обязан был бы в неё попасть,
    // значит его удалили на сервере. Кадры старше хвоста — из ещё не перечитанных страниц.
    if (complete || tail === undefined || compareItems(item, tail) < 0) continue;
    kept.push(item);
  }
  let items = kept;
  for (const item of page) {
    if (present.has(item.id)) continue;
    items = insertOrdered(items, item);
  }
  return items;
}

function mergeItem(projectId: ProjectId, item: Item, keepDate = true): void {
  const current = galleryState(projectId);
  const at = current.items.findIndex((candidate) => candidate.id === item.id);
  if (at < 0) {
    emit(projectId, { ...current, items: insertOrdered(current.items, item) });
    persist(projectId);
    return;
  }
  const items = [...current.items];
  items[at] = withKeptDate(current.items[at], item, keepDate);
  emit(projectId, { ...current, items });
  persist(projectId);
}

/** Сервер принимает до тысячи кадров за запрос; пачки меньше, чтобы ответ не разрастался. */
const LINK_REFRESH_BATCH = 200;

/**
 * Обновляет ссылки на превью у уже показанных кадров из кэша: подписанные ссылки
 * живут 15 минут, и без обновления старые плитки перестают грузиться.
 */
async function refreshStaleLinks(projectId: ProjectId, itemIds: ProjectItemId[]): Promise<void> {
  for (let at = 0; at < itemIds.length; at += LINK_REFRESH_BATCH) {
    await refreshItems(projectId, itemIds.slice(at, at + LINK_REFRESH_BATCH));
  }
}

export async function loadGallery(projectId: ProjectId, force = false): Promise<void> {
  const running = inFlight.get(projectId);
  if (running) return running;
  if (galleryState(projectId).status !== 'ready') hydrateGallery(projectId);
  if (!force && fresh(projectId)) return;
  const run = (async () => {
    const current = galleryState(projectId);
    if (current.items.length === 0) emit(projectId, { ...current, status: 'loading', error: null });
    try {
      const page = await listGallery(requireToken(), projectId);
      const now = galleryState(projectId);
      const complete = page.nextCursor === null;
      const items = mergePage(now.items, page.items, complete);
      const pageTail = page.items.at(-1);
      // Если уже показаны более старые страницы, курсор остаётся на последней из них.
      const beyond =
        pageTail !== undefined && items.some((item) => compareItems(item, pageTail) > 0);
      const nextCursor = complete ? null : beyond ? now.nextCursor : page.nextCursor;
      emit(projectId, { status: 'ready', items, nextCursor, error: null });
      persist(projectId);
      // Первая страница пришла со свежими ссылками; у кадров из кэша старше неё
      // ссылки могли протухнуть — обновляем их пакетно, порядок и даты не трогаем.
      const pageIds = new Set(page.items.map((item) => item.id));
      const stale = items.filter((item) => !pageIds.has(item.id)).map((item) => item.id);
      if (stale.length > 0) {
        void refreshStaleLinks(projectId, stale).catch((error) => {
          console.warn(`links for cached items of ${projectId} were not refreshed:`, error);
        });
      }
    } catch (error) {
      emit(projectId, {
        ...galleryState(projectId),
        status: galleryState(projectId).items.length > 0 ? 'ready' : 'error',
        error,
      });
    } finally {
      inFlight.delete(projectId);
    }
  })();
  inFlight.set(projectId, run);
  return run;
}

export async function loadMoreGallery(projectId: ProjectId): Promise<void> {
  const running = inFlight.get(projectId);
  if (running) return running;
  const current = galleryState(projectId);
  if (current.nextCursor === null) return;
  const run = (async () => {
    try {
      const page = await listGallery(requireToken(), projectId, {
        cursor: current.nextCursor ?? undefined,
      });
      const now = galleryState(projectId);
      // Пока страница ехала, список могли догрузить целиком — тогда эта страница лишняя.
      if (now.nextCursor !== current.nextCursor) return;
      const seen = new Set(now.items.map((item) => item.id));
      let items = now.items;
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        items = insertOrdered(items, item);
      }
      emit(projectId, {
        status: 'ready',
        items,
        nextCursor: page.nextCursor,
        error: null,
      });
      persist(projectId);
    } catch (error) {
      emit(projectId, { ...galleryState(projectId), error });
    } finally {
      inFlight.delete(projectId);
    }
  })();
  inFlight.set(projectId, run);
  return run;
}

const allLoads = new Map<ProjectId, Promise<Item[]>>();

export function refreshGalleryAll(projectId: ProjectId, force = false): Promise<Item[]> {
  const running = allLoads.get(projectId);
  if (running) return running;
  if (galleryState(projectId).status !== 'ready') hydrateGallery(projectId);
  const current = galleryState(projectId);
  // Неполная страница не считается полной галереей, даже если кеш свежий.
  if (!force && current.nextCursor === null && fresh(projectId)) {
    return Promise.resolve(current.items);
  }
  const request = (
    force
      ? fetchGalleryAll(projectId)
      : fetchGalleryAll(projectId).catch(() => galleryState(projectId).items)
  ).finally(() => allLoads.delete(projectId));
  allLoads.set(projectId, request);
  return request;
}

async function fetchGalleryAll(projectId: ProjectId): Promise<Item[]> {
  const pending = inFlight.get(projectId);
  if (pending) await pending.catch(() => undefined);
  const tokenValue = requireToken();
  const items = new Map<ProjectItemId, Item>();
  let cursor: string | undefined;
  do {
    const page = await listGallery(tokenValue, projectId, { limit: 200, cursor });
    for (const item of page.items) items.set(item.id, item);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  const list = [...items.values()];
  const merged = mergePage(galleryState(projectId).items, list, true);
  emit(projectId, { status: 'ready', items: merged, nextCursor: null, error: null });
  persist(projectId);
  return merged;
}

export async function loadItem(projectId: ProjectId, itemId: ProjectItemId): Promise<Item> {
  return refreshItem(projectId, itemId);
}

export function refreshItem(projectId: ProjectId, itemId: ProjectItemId): Promise<Item> {
  const key = `${projectId}:${itemId}`;
  const running = itemLoads.get(key);
  if (running) return running;
  const request = getItem(requireToken(), projectId, itemId)
    .then((item) => {
      mergeItem(projectId, item);
      return item;
    })
    .finally(() => itemLoads.delete(key));
  itemLoads.set(key, request);
  return request;
}

export async function updateItem(
  projectId: ProjectId,
  itemId: ProjectItemId,
  comment: string | null,
): Promise<Item> {
  const item = await updateItemComment(requireToken(), projectId, itemId, comment);
  mergeItem(projectId, item);
  return item;
}

export async function updateMediaInfo(
  projectId: ProjectId,
  itemId: ProjectItemId,
  patch: MediaPatch,
): Promise<Item> {
  const item = itemById(projectId, itemId) ?? (await loadItem(projectId, itemId));
  const media = await apiUpdateMedia(requireToken(), projectId, item.media.id, patch);
  const updated = { ...item, media };
  mergeItem(projectId, updated, patch.capturedAt === undefined);
  return updated;
}

/** Обновляет несколько кадров одним запросом: опрос обработки не шлёт запрос на каждый кадр. */
export async function refreshItems(
  projectId: ProjectId,
  itemIds: ProjectItemId[],
): Promise<Item[]> {
  if (itemIds.length === 0) return [];
  const fresh = await apiItemViews(requireToken(), projectId, itemIds);
  const current = galleryState(projectId);
  if (current.items.length === 0 || fresh.length === 0) return fresh;
  const byId = new Map(fresh.map((item) => [item.id, item]));
  const changed = fresh.some((next) => {
    const prev = current.items.find((item) => item.id === next.id);
    if (!prev) return true;
    const dims = prev.media.meta.dimensions;
    const nextDims = next.media.meta.dimensions;
    return (
      prev.derive !== next.derive ||
      prev.links.small !== next.links.small ||
      prev.links.middle !== next.links.middle ||
      prev.variants.compressed !== next.variants.compressed ||
      prev.variants.previews.large !== next.variants.previews.large ||
      prev.media.meta.duration !== next.media.meta.duration ||
      dims?.width !== nextDims?.width ||
      dims?.height !== nextDims?.height
    );
  });
  if (changed) {
    emit(projectId, {
      ...current,
      items: current.items.map((item) => {
        const next = byId.get(item.id);
        return next ? withKeptDate(item, next, true) : item;
      }),
    });
    persist(projectId);
  }
  return fresh;
}

export async function retryDerive(projectId: ProjectId, itemId: ProjectItemId): Promise<void> {
  const derive = await apiRetryDerive(requireToken(), projectId, itemId);
  const item = itemById(projectId, itemId);
  if (item && item.derive !== derive) mergeItem(projectId, { ...item, derive });
  await refreshItem(projectId, itemId).catch(() => undefined);
}

export async function removeItem(projectId: ProjectId, itemId: ProjectItemId): Promise<void> {
  const item = itemById(projectId, itemId);
  if (!item) return;
  try {
    await deleteMedia(requireToken(), projectId, item.media.id);
  } catch (error) {
    // Сервер мог уже удалить кадр и упасть только на чистке файлов в хранилище.
    console.warn(`deleting item ${itemId} failed, reloading gallery:`, error);
    await loadGallery(projectId, true);
    if (itemById(projectId, itemId)) throw error;
    return;
  }
  const current = galleryState(projectId);
  emit(projectId, {
    ...current,
    items: current.items.filter((candidate) => candidate.id !== itemId),
  });
  persist(projectId);
}

export async function removeItems(
  projectId: ProjectId,
  itemIds: ProjectItemId[],
): Promise<{ failed: number }> {
  const targets = itemIds.flatMap((id) => {
    const item = itemById(projectId, id);
    return item ? [{ id, mediaId: item.media.id }] : [];
  });
  const results = await Promise.allSettled(
    targets.map((target) => deleteMedia(requireToken(), projectId, target.mediaId)),
  );
  const gone = new Set(
    targets.filter((_, at) => results[at]?.status === 'fulfilled').map((target) => target.id),
  );
  if (gone.size > 0) {
    const current = galleryState(projectId);
    emit(projectId, {
      ...current,
      items: current.items.filter((candidate) => !gone.has(candidate.id)),
    });
    persist(projectId);
  }
  const rejected = targets.flatMap((target, at) => {
    const result = results[at];
    if (result?.status !== 'rejected') return [];
    console.warn(`deleting item ${target.id} failed:`, result.reason);
    return [target];
  });
  if (rejected.length === 0) return { failed: 0 };
  // Упадок мог случиться уже после удаления в базе: сверяемся с сервером, что осталось.
  await loadGallery(projectId, true);
  return { failed: rejected.filter((target) => itemById(projectId, target.id)).length };
}

onSignOut(clearGalleries);
onProjectDeleted(forgetGallery);
