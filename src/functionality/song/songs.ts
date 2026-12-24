import { onSignOut, requireToken } from '@/functionality/auth/session';
import { onProjectDeleted } from '@/functionality/project/projects';
import {
  attachSong as apiAttachSong,
  detachSong as apiDetachSong,
  generateSong as apiGenerateSong,
  getSong,
  listLibrarySongs,
  listProjectSongs,
} from '@/integrations/api';
import type { Song } from '@/models';
import type { ProjectId, SongId } from '@/types/id';

import { CACHE_TTL, dropCached, readCached, writeCached } from '../cache';

export type SongsState = {
  status: 'loading' | 'ready' | 'error';
  items: Song[];
  nextOffset: number | null;
  error: unknown;
};

type Stored = {
  items: Song[];
  nextOffset: number | null;
};

const EMPTY: SongsState = {
  status: 'loading',
  items: [],
  nextOffset: null,
  error: null,
};

const projectStates = new Map<ProjectId, SongsState>();
const projectInFlight = new Map<ProjectId, Promise<void>>();
let library: SongsState = EMPTY;
let libraryInFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const projectCache = (projectId: ProjectId) => `songs-v4-${projectId}`;
const libraryCache = 'songs-library-v4';

export const projectSongsState = (projectId: ProjectId): SongsState =>
  projectStates.get(projectId) ?? EMPTY;

export const librarySongsState = (): SongsState => library;

export const subscribeSongs = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function notify(): void {
  for (const listener of listeners) listener();
}

function persistProject(projectId: ProjectId): void {
  const current = projectSongsState(projectId);
  writeCached(projectCache(projectId), {
    items: current.items,
    nextOffset: current.nextOffset,
  } satisfies Stored);
}

export function hydrateProjectSongs(projectId: ProjectId): void {
  const stored = readCached<Stored>(projectCache(projectId), CACHE_TTL.projectSongs);
  if (!stored || !Array.isArray(stored.value.items)) return;
  projectStates.set(projectId, {
    status: 'ready',
    items: stored.value.items,
    nextOffset: stored.value.nextOffset,
    error: null,
  });
  notify();
}

export function hydrateLibrarySongs(): void {
  const stored = readCached<Stored>(libraryCache, CACHE_TTL.librarySongs);
  if (!stored || !Array.isArray(stored.value.items)) return;
  library = {
    status: 'ready',
    items: stored.value.items,
    nextOffset: stored.value.nextOffset,
    error: null,
  };
  notify();
}

export async function loadProjectSongs(projectId: ProjectId, force = false): Promise<void> {
  const existing = projectInFlight.get(projectId);
  if (existing) return existing;
  if (projectSongsState(projectId).status !== 'ready') hydrateProjectSongs(projectId);
  if (!force && readCached(projectCache(projectId), CACHE_TTL.projectSongs)?.fresh) return;
  const current = projectSongsState(projectId);
  if (current.items.length === 0) {
    projectStates.set(projectId, { ...current, status: 'loading', error: null });
    notify();
  }
  const request = listProjectSongs(requireToken(), projectId)
    .then((page) => {
      projectStates.set(projectId, {
        status: 'ready',
        items: page.items,
        nextOffset: page.nextOffset,
        error: null,
      });
      persistProject(projectId);
      notify();
    })
    .catch((error: unknown) => {
      projectStates.set(projectId, {
        ...projectSongsState(projectId),
        status: projectSongsState(projectId).items.length > 0 ? 'ready' : 'error',
        error,
      });
      notify();
      throw error;
    })
    .finally(() => projectInFlight.delete(projectId));
  projectInFlight.set(projectId, request);
  return request;
}

export async function loadLibrarySongs(force = false): Promise<void> {
  if (libraryInFlight) return libraryInFlight;
  if (!force && readCached(libraryCache, CACHE_TTL.librarySongs)?.fresh) return;
  if (library.items.length === 0) {
    library = { ...library, status: 'loading', error: null };
    notify();
  }
  const request = listLibrarySongs(requireToken())
    .then((page) => {
      library = {
        status: 'ready',
        items: page.items,
        nextOffset: page.nextOffset,
        error: null,
      };
      writeCached(libraryCache, {
        items: library.items,
        nextOffset: library.nextOffset,
      } satisfies Stored);
      notify();
    })
    .catch((error: unknown) => {
      library = {
        ...library,
        status: library.items.length > 0 ? 'ready' : 'error',
        error,
      };
      notify();
      throw error;
    })
    .finally(() => {
      libraryInFlight = null;
    });
  libraryInFlight = request;
  return request;
}

function forgetProjectSongs(projectId: string): void {
  projectStates.delete(projectId);
  dropCached(projectCache(projectId));
  notify();
}

export function clearSongs(): void {
  for (const projectId of projectStates.keys()) dropCached(projectCache(projectId));
  projectStates.clear();
  library = EMPTY;
  dropCached(libraryCache);
  notify();
}

export async function attachProjectSong(projectId: ProjectId, songId: SongId): Promise<void> {
  await apiAttachSong(requireToken(), projectId, songId);
  await loadProjectSongs(projectId, true);
}

export async function detachProjectSong(projectId: ProjectId, songId: SongId): Promise<void> {
  await apiDetachSong(requireToken(), projectId, songId);
  await loadProjectSongs(projectId, true);
}

export async function generateProjectSong(
  projectId: ProjectId,
  input: { seconds: number; prompt: string | null; payFrom: 'project' | 'user' },
): Promise<Song> {
  const song = await apiGenerateSong(requireToken(), projectId, input);
  await loadProjectSongs(projectId, true);
  return song;
}

export async function songUrl(songId: SongId): Promise<string> {
  return (await getSong(requireToken(), songId)).url;
}

onProjectDeleted(forgetProjectSongs);
onSignOut(clearSongs);
