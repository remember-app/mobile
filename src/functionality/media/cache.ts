import { Image } from 'expo-image';

import { onSignOut } from '@/functionality/auth/session';
import { CACHE_TTL, readCached, writeCached } from '@/functionality/cache';
import { cacheFolderUsage, clearCache as clearDataCache } from '@/integrations/files/cache';
import {
  clearMediaCache,
  clearMediaGroup,
  DOWNLOAD_PRIORITY,
  keepUrl,
  mediaCacheUsage,
} from '@/integrations/files/media-cache';
import { saveToPhone, shareFiles } from '@/integrations/files/save';
import { hasVariant, type Item, type Movie } from '@/models';

import { cachedVariant, compressedVariantOf, keepVariant } from './source';

export const cachedDetail = (item: Item): string | null => cachedVariant(item, 'detail');

export const ensureDetail = (
  item: Item,
  priority: number = DOWNLOAD_PRIORITY.background,
): Promise<string | null> => keepVariant(item, 'detail', priority);

export type SavePhase = 'downloading' | 'saving' | 'done' | 'failed';
export type SaveStatus = { phase: SavePhase };

const saves = new Map<string, SaveStatus>();
const saveInFlight = new Map<string, Promise<boolean>>();
const saveListeners = new Set<() => void>();

function publishSave(id: string, status: SaveStatus): void {
  const current = saves.get(id);
  if (current?.phase === status.phase) return;
  saves.set(id, status);
  for (const listener of saveListeners) listener();
}

export function saveStatusOf(id: string): SaveStatus | null {
  return saves.get(id) ?? null;
}

export function subscribeSaves(listener: () => void): () => void {
  saveListeners.add(listener);
  return () => {
    saveListeners.delete(listener);
  };
}

async function saveToGallery(id: string, ensure: () => Promise<string | null>): Promise<boolean> {
  const running = saveInFlight.get(id);
  if (running) return running;
  const request = (async () => {
    publishSave(id, { phase: 'downloading' });
    let local: string | null;
    try {
      local = await ensure();
    } catch (error) {
      console.warn(`media ${id} could not be downloaded:`, error);
      publishSave(id, { phase: 'failed' });
      return false;
    }
    if (!local) {
      publishSave(id, { phase: 'failed' });
      return false;
    }
    publishSave(id, { phase: 'saving' });
    try {
      const saved = await saveToPhone(local);
      publishSave(id, { phase: saved ? 'done' : 'failed' });
      return saved;
    } catch (error) {
      console.warn(`media ${id} could not be saved to the gallery:`, error);
      publishSave(id, { phase: 'failed' });
      return false;
    }
  })().finally(() => saveInFlight.delete(id));
  saveInFlight.set(id, request);
  return request;
}

export function saveItemToPhone(item: Item): Promise<boolean> {
  return saveToGallery(item.id, () => keepVariant(item, 'original', DOWNLOAD_PRIORITY.focused));
}

export function saveMovieToPhone(movie: Movie): Promise<boolean> {
  return saveToGallery(movie.id, () =>
    movie.videoUrl
      ? keepUrl(movie.videoUrl, movie.projectId, 'misc', DOWNLOAD_PRIORITY.focused)
      : Promise.resolve(null),
  );
}

export async function saveItemsToPhone(items: Item[]): Promise<{ saved: number; failed: number }> {
  const results = await Promise.all(items.map((item) => saveItemToPhone(item)));
  const saved = results.filter(Boolean).length;
  return { saved, failed: results.length - saved };
}

export type ShareOutcome =
  | { outcome: 'shared'; count: number }
  | { outcome: 'processing'; count: number }
  | { outcome: 'failed'; count: number };

export async function shareItems(items: Item[]): Promise<ShareOutcome> {
  if (items.length === 0) return { outcome: 'shared', count: 0 };
  const pending = items.filter((item) => !hasVariant(item, compressedVariantOf(item))).length;
  if (pending > 0) return { outcome: 'processing', count: pending };
  const locals = await Promise.all(
    items.map(async (item) => {
      try {
        return await keepVariant(item, compressedVariantOf(item), DOWNLOAD_PRIORITY.focused);
      } catch (error) {
        console.warn(`compressed media ${item.id} could not be downloaded:`, error);
        return null;
      }
    }),
  );
  const ready = locals.filter((local): local is string => local !== null);
  if (ready.length !== items.length) {
    return { outcome: 'failed', count: items.length - ready.length };
  }
  try {
    await shareFiles(ready);
    return { outcome: 'shared', count: ready.length };
  } catch (error) {
    console.warn('media could not be shared:', error);
    return { outcome: 'failed', count: ready.length };
  }
}

export async function shareMovie(movie: Movie): Promise<ShareOutcome> {
  if (!movie.previewUrl) return { outcome: 'processing', count: 1 };
  let local: string | null;
  try {
    local = await keepUrl(movie.previewUrl, movie.projectId, 'misc', DOWNLOAD_PRIORITY.focused);
  } catch (error) {
    console.warn(`compressed movie ${movie.id} could not be downloaded:`, error);
    return { outcome: 'failed', count: 1 };
  }
  if (!local) return { outcome: 'failed', count: 1 };
  try {
    await shareFiles([local]);
    return { outcome: 'shared', count: 1 };
  } catch (error) {
    console.warn(`movie ${movie.id} could not be shared:`, error);
    return { outcome: 'failed', count: 1 };
  }
}

export type CacheUsage = {
  total: number;
  projects: { id: string; bytes: number }[];
  other: { id: string; bytes: number }[];
  data: number;
};

const USAGE_KEY = 'device-usage';

/** Последнее измеренное занятое место — сразу для экрана, даже если оно просрочено. */
export function cachedCacheUsage(): CacheUsage | null {
  return readCached<CacheUsage>(USAGE_KEY, CACHE_TTL.deviceUsage)?.value ?? null;
}

export async function refreshCacheUsage(force = false): Promise<CacheUsage> {
  const stored = readCached<CacheUsage>(USAGE_KEY, CACHE_TTL.deviceUsage);
  if (stored && !force && stored.fresh) return stored.value;
  const media = await mediaCacheUsage();
  const data = cacheFolderUsage();
  const usage: CacheUsage = {
    total: media.total + data,
    projects: media.projects,
    other: media.other,
    data,
  };
  writeCached(USAGE_KEY, usage);
  return usage;
}

export const clearCache = (): void => {
  clearMediaCache();
  saves.clear();
  for (const listener of saveListeners) listener();
  clearDataCache();
  void Image.clearDiskCache();
  void Image.clearMemoryCache();
};

export const clearMemoryMedia = (projectIds: readonly string[]): void => {
  for (const projectId of projectIds) clearMediaGroup(projectId);
};

export const clearSystemMedia = (orphanProjects: readonly string[] = []): void => {
  for (const projectId of orphanProjects) clearMediaGroup(projectId);
  clearMediaGroup(null);
};

export const clearServerCache = (): void => {
  clearDataCache();
};

onSignOut(clearCache);
