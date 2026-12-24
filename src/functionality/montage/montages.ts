import { onSignOut, requireToken } from '@/functionality/auth/session';
import { onProjectDeleted } from '@/functionality/project/projects';
import {
  createMontage as apiCreate,
  listMontages as apiList,
  listMontagePreferences as apiPreferences,
  previewMontage as apiPreview,
  retryMontage as apiRetry,
  listMontageTemplates as apiTemplates,
} from '@/integrations/api';
import type { MontageCreateRequest, MontagePreviewResponse } from '@/integrations/api/contract';
import type { Montage, MontagePreferenceCatalog, MontageTemplate } from '@/models';
import type { MontageId, ProjectId } from '@/types/id';

import { CACHE_TTL, dropCached, readCached, writeCached } from '../cache';

export type MontagesState = {
  status: 'loading' | 'ready' | 'error';
  items: Montage[];
  nextOffset: number | null;
  error: unknown;
};

type Stored = {
  items: Montage[];
  nextOffset: number | null;
};

const EMPTY: MontagesState = {
  status: 'loading',
  items: [],
  nextOffset: null,
  error: null,
};

const states = new Map<ProjectId, MontagesState>();
const inFlight = new Map<ProjectId, Promise<void>>();
const pollers = new Map<ProjectId, { count: number; timer: ReturnType<typeof setInterval> }>();
const listeners = new Set<() => void>();
const POLL_MS = 3000;

const cacheName = (projectId: ProjectId) => `montages-${projectId}`;
const templatesCache = (projectId: ProjectId) => `montage-templates-${projectId}`;
const preferencesCache = (projectId: ProjectId) => `montage-preferences-${projectId}`;

export const montagesState = (projectId: ProjectId | undefined): MontagesState =>
  projectId ? (states.get(projectId) ?? EMPTY) : EMPTY;

export const subscribeMontages = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(projectId: ProjectId, next: MontagesState): void {
  states.set(projectId, next);
  for (const listener of listeners) listener();
}

function revive(montage: Montage): Montage {
  return { ...montage, createdAt: new Date(montage.createdAt) };
}

function persist(projectId: ProjectId): void {
  const current = montagesState(projectId);
  writeCached(cacheName(projectId), {
    items: current.items,
    nextOffset: current.nextOffset,
  } satisfies Stored);
}

export function hydrateMontages(projectId: ProjectId): void {
  const stored = readCached<Stored>(cacheName(projectId), CACHE_TTL.montages);
  if (!stored || !Array.isArray(stored.value.items)) return;
  emit(projectId, {
    status: 'ready',
    items: stored.value.items.map(revive),
    nextOffset: stored.value.nextOffset,
    error: null,
  });
}

export async function loadMontages(projectId: ProjectId, force = false): Promise<void> {
  const existing = inFlight.get(projectId);
  if (existing) return existing;
  if (montagesState(projectId).status !== 'ready') hydrateMontages(projectId);
  if (!force && readCached(cacheName(projectId), CACHE_TTL.montages)?.fresh) return;
  const current = montagesState(projectId);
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
        ...montagesState(projectId),
        status: montagesState(projectId).items.length > 0 ? 'ready' : 'error',
        error,
      });
      throw error;
    })
    .finally(() => inFlight.delete(projectId));
  inFlight.set(projectId, request);
  return request;
}

/** Один опрос на проект, сколько бы экранов его ни просили одновременно. */
export function watchMontages(projectId: ProjectId): () => void {
  let poller = pollers.get(projectId);
  if (!poller) {
    poller = {
      count: 0,
      timer: setInterval(() => {
        void loadMontages(projectId, true).catch(() => undefined);
      }, POLL_MS),
    };
    pollers.set(projectId, poller);
  }
  poller.count += 1;
  return () => {
    const current = pollers.get(projectId);
    if (!current) return;
    current.count -= 1;
    if (current.count > 0) return;
    clearInterval(current.timer);
    pollers.delete(projectId);
  };
}

export async function createMontage(
  projectId: ProjectId,
  input: MontageCreateRequest,
): Promise<Montage> {
  const created = await apiCreate(requireToken(), projectId, input);
  const current = montagesState(projectId);
  emit(projectId, {
    status: 'ready',
    items: [created, ...current.items],
    nextOffset: current.nextOffset,
    error: null,
  });
  persist(projectId);
  return created;
}

export async function loadMontageTemplates(projectId: ProjectId): Promise<MontageTemplate[]> {
  const key = templatesCache(projectId);
  const cached = readCached<MontageTemplate[]>(key, CACHE_TTL.montageTemplates);
  if (cached) {
    if (!cached.fresh) {
      void apiTemplates(requireToken(), projectId)
        .then((items) => writeCached(key, items))
        .catch(() => undefined);
    }
    return cached.value;
  }
  const items = await apiTemplates(requireToken(), projectId);
  writeCached(key, items);
  return items;
}

export async function loadMontagePreferences(
  projectId: ProjectId,
): Promise<MontagePreferenceCatalog> {
  const key = preferencesCache(projectId);
  const cached = readCached<MontagePreferenceCatalog>(key, CACHE_TTL.montagePreferences);
  if (cached) {
    if (!cached.fresh) {
      void apiPreferences(requireToken(), projectId)
        .then((items) => writeCached(key, items))
        .catch(() => undefined);
    }
    return cached.value;
  }
  const items = await apiPreferences(requireToken(), projectId);
  writeCached(key, items);
  return items;
}

export function previewMontage(
  projectId: ProjectId,
  input: Omit<MontageCreateRequest, 'payFrom'>,
): Promise<MontagePreviewResponse> {
  return apiPreview(requireToken(), projectId, input);
}

export async function retryMontage(projectId: ProjectId, montageId: MontageId): Promise<Montage> {
  const updated = await apiRetry(requireToken(), projectId, montageId);
  const current = montagesState(projectId);
  emit(projectId, {
    ...current,
    items: current.items.map((item) => (item.id === updated.id ? updated : item)),
  });
  persist(projectId);
  return updated;
}

function forgetMontages(projectId: string): void {
  const poller = pollers.get(projectId as ProjectId);
  if (poller) clearInterval(poller.timer);
  pollers.delete(projectId as ProjectId);
  states.delete(projectId);
  dropCached(cacheName(projectId));
  dropCached(templatesCache(projectId as ProjectId));
  dropCached(preferencesCache(projectId as ProjectId));
  for (const listener of listeners) listener();
}

export function clearMontages(): void {
  for (const poller of pollers.values()) clearInterval(poller.timer);
  pollers.clear();
  for (const projectId of states.keys()) {
    dropCached(cacheName(projectId));
    dropCached(templatesCache(projectId));
    dropCached(preferencesCache(projectId));
  }
  states.clear();
  for (const listener of listeners) listener();
}

onProjectDeleted(forgetMontages);
onSignOut(clearMontages);
