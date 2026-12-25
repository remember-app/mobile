import { systemMedia } from '@/integrations/api';
import { toSystemMedia } from '@/integrations/api/map';
import { readCache, writeCache } from '@/integrations/files/cache';
import { DOWNLOAD_PRIORITY, keepUrl } from '@/integrations/files/media-cache';
import type { SystemMediaItem } from '@/models';

const CACHE = 'system-media';

let items: SystemMediaItem[] = readCache<SystemMediaItem[]>(CACHE) ?? [];
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

export const systemMediaState = (): SystemMediaItem[] => items;

export const subscribeSystemMedia = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function loadSystemMedia(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const answer = await systemMedia();
      items = await Promise.all(
        answer.items.map(async (wire) => {
          const item = toSystemMedia(wire);
          const local = await keepUrl(item.url, null, 'system', DOWNLOAD_PRIORITY.focused);
          return { ...item, url: local ?? item.url };
        }),
      );
      writeCache(CACHE, items);
      for (const listener of listeners) listener();
    } catch (error) {
      console.warn('system media could not be loaded:', error);
    } finally {
      loading = null;
    }
  })();
  return loading;
}
