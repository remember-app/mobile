import { readCache, removeCache, writeCache } from '@/integrations/files/cache';

/** Срок жизни каждого вида данных в общем кеше приложения. */
export const CACHE_TTL = {
  session: 60_000,
  avatar: 10 * 60_000,
  projects: 2 * 60_000,
  contacts: 5 * 60_000,
  suggestions: 10 * 60_000,
  ownSongs: 5 * 60_000,
  librarySongs: 30 * 60_000,
  gallery: 60_000,
  labels: 10 * 60_000,
  members: 5 * 60_000,
  montages: 30_000,
  movies: 60_000,
  projectSongs: 10 * 60_000,
  invite: 10 * 60_000,
  analysisJobs: 30_000,
  montageTemplates: 60 * 60_000,
  montagePreferences: 60 * 60_000,
  deviceUsage: 30_000,
} as const;

type Entry<T> = { at: number; value: T };

export type Cached<T> = { value: T; at: number; fresh: boolean };

export function cacheFresh(at: number, ttl: number): boolean {
  return Date.now() - at < ttl;
}

export function readCached<T>(key: string, ttl: number): Cached<T> | null {
  const raw = readCache<Entry<T>>(key);
  if (!raw || typeof raw !== 'object' || typeof raw.at !== 'number' || !('value' in raw)) {
    return null;
  }
  return { value: raw.value, at: raw.at, fresh: cacheFresh(raw.at, ttl) };
}

export function writeCached<T>(key: string, value: T): void {
  writeCache(key, { at: Date.now(), value } satisfies Entry<T>);
}

export function dropCached(key: string): void {
  removeCache(key);
}
