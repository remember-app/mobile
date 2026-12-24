import { onSignOut, requireToken } from '@/functionality/auth/session';
import { onProjectDeleted } from '@/functionality/project/projects';
import {
  deleteMovie as apiDelete,
  listMovies as apiList,
  renameMovie as apiRename,
} from '@/integrations/api';
import type { Movie } from '@/models';
import type { MovieId, ProjectId } from '@/types/id';

import { CACHE_TTL, dropCached, readCached, writeCached } from '../cache';

export type MoviesState = {
  status: 'loading' | 'ready' | 'error';
  items: Movie[];
  nextOffset: number | null;
  error: unknown;
};

type Stored = {
  items: Movie[];
  nextOffset: number | null;
};

const EMPTY: MoviesState = {
  status: 'loading',
  items: [],
  nextOffset: null,
  error: null,
};

const states = new Map<ProjectId, MoviesState>();
const inFlight = new Map<ProjectId, Promise<void>>();
const listeners = new Set<() => void>();

const cacheName = (projectId: ProjectId) => `movies-v2-${projectId}`;

export const moviesState = (projectId: ProjectId | undefined): MoviesState =>
  projectId ? (states.get(projectId) ?? EMPTY) : EMPTY;

export const subscribeMovies = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(projectId: ProjectId, next: MoviesState): void {
  states.set(projectId, next);
  for (const listener of listeners) listener();
}

function revive(movie: Movie): Movie {
  return { ...movie, createdAt: new Date(movie.createdAt) };
}

function persist(projectId: ProjectId): void {
  const current = moviesState(projectId);
  writeCached(cacheName(projectId), {
    items: current.items,
    nextOffset: current.nextOffset,
  } satisfies Stored);
}

export function hydrateMovies(projectId: ProjectId): void {
  const stored = readCached<Stored>(cacheName(projectId), CACHE_TTL.movies);
  if (!stored || !Array.isArray(stored.value.items)) return;
  emit(projectId, {
    status: 'ready',
    items: stored.value.items.map(revive),
    nextOffset: stored.value.nextOffset,
    error: null,
  });
}

export async function loadMovies(projectId: ProjectId, force = false): Promise<void> {
  const existing = inFlight.get(projectId);
  if (existing) return existing;
  if (moviesState(projectId).status !== 'ready') hydrateMovies(projectId);
  if (!force && readCached(cacheName(projectId), CACHE_TTL.movies)?.fresh) return;
  const current = moviesState(projectId);
  if (current.items.length === 0) emit(projectId, { ...current, status: 'loading', error: null });
  const request = apiList(requireToken(), projectId)
    .then((page) => {
      emit(projectId, {
        status: 'ready',
        items: page.items.map(revive),
        nextOffset: page.nextOffset,
        error: null,
      });
      persist(projectId);
    })
    .catch((error: unknown) => {
      emit(projectId, {
        ...moviesState(projectId),
        status: moviesState(projectId).items.length > 0 ? 'ready' : 'error',
        error,
      });
      throw error;
    })
    .finally(() => inFlight.delete(projectId));
  inFlight.set(projectId, request);
  return request;
}

export async function renameMovie(
  projectId: ProjectId,
  movieId: MovieId,
  name: string,
): Promise<Movie> {
  const renamed = await apiRename(requireToken(), projectId, movieId, name);
  const current = moviesState(projectId);
  emit(projectId, {
    ...current,
    items: current.items.map((movie) => (movie.id === movieId ? renamed : movie)),
  });
  persist(projectId);
  return renamed;
}

export async function removeMovie(projectId: ProjectId, movieId: MovieId): Promise<void> {
  await apiDelete(requireToken(), projectId, movieId);
  const current = moviesState(projectId);
  emit(projectId, {
    ...current,
    items: current.items.filter((movie) => movie.id !== movieId),
  });
  persist(projectId);
}

function forgetMovies(projectId: string): void {
  states.delete(projectId);
  dropCached(cacheName(projectId));
  for (const listener of listeners) listener();
}

export function clearMovies(): void {
  for (const projectId of states.keys()) dropCached(cacheName(projectId));
  states.clear();
  for (const listener of listeners) listener();
}

onProjectDeleted(forgetMovies);
onSignOut(clearMovies);
