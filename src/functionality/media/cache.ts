import { File } from 'expo-file-system';
import { Image } from 'expo-image';

import { onSignOut } from '@/functionality/auth/session';
import { CACHE_TTL, readCached, writeCached } from '@/functionality/cache';
import { cacheFolderUsage, clearCache as clearDataCache } from '@/integrations/files/cache';
import {
  clearMediaCache,
  clearMediaGroup,
  DOWNLOAD_PRIORITY,
  mediaCacheUsage,
} from '@/integrations/files/media-cache';
import { saveToPhone, shareFile } from '@/integrations/files/save';
import type { Item } from '@/models';

import { cachedVariant, keepVariant } from './source';

export const cachedDetail = (item: Item): string | null => cachedVariant(item, 'detail');

export const ensureDetail = (
  item: Item,
  priority: number = DOWNLOAD_PRIORITY.background,
): Promise<string | null> => keepVariant(item, 'detail', priority);

const ensureOriginal = (item: Item): Promise<string | null> =>
  keepVariant(item, 'original', DOWNLOAD_PRIORITY.focused);

function dropTemporary(uri: string): void {
  try {
    new File(uri).delete();
  } catch {
    // the temporary original is already gone
  }
}

export async function saveItemToPhone(item: Item): Promise<boolean> {
  const local = await ensureOriginal(item);
  if (!local) return false;
  return saveToPhone(local);
}

export async function saveItemsToPhone(items: Item[]): Promise<{ saved: number; failed: number }> {
  let saved = 0;
  let failed = 0;
  for (const item of items) {
    if (await saveItemToPhone(item)) saved += 1;
    else failed += 1;
  }
  return { saved, failed };
}

export async function shareItem(item: Item): Promise<void> {
  const local = await ensureOriginal(item);
  if (!local) throw new Error('the original is not available');
  await shareFile(local);
  dropTemporary(local);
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
