import { currentToken, onSignOut } from '@/functionality/auth/session';
import {
  createProject as apiCreateProject,
  deleteProject as apiDeleteProject,
  getProject as apiGetProject,
  updateProject as apiUpdateProject,
  listProjects,
} from '@/integrations/api';
import type { Contribution, Project, ProjectCard } from '@/models';
import type { ProjectId } from '@/types/id';

import { CACHE_TTL, dropCached, readCached, writeCached } from '../cache';

const CACHE = 'projects';

export type ProjectSort = 'date' | 'recent';

export type ProjectsState = {
  status: 'loading' | 'ready' | 'error';
  cards: ProjectCard[];
  nextOffset: number | null;
  error: unknown;
  sort: ProjectSort;
};

type Stored = {
  cards: ProjectCard[];
  nextOffset: number | null;
  sort: ProjectSort;
  opened: Record<string, number>;
};

let state: ProjectsState = {
  status: 'loading',
  cards: [],
  nextOffset: null,
  error: null,
  sort: 'date',
};
let sort: ProjectSort = 'date';
let opened: Record<string, number> = {};
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const deletedListeners = new Set<(projectId: string) => void>();

export function onProjectDeleted(listener: (projectId: string) => void): () => void {
  deletedListeners.add(listener);
  return () => {
    deletedListeners.delete(listener);
  };
}

export const projectsState = (): ProjectsState => state;

export const subscribeProjects = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(next: ProjectsState): void {
  state = next;
  for (const listener of listeners) listener();
}

function revive(card: ProjectCard): ProjectCard {
  return {
    ...card,
    description: card.description ?? '',
    eventStart: new Date(card.eventStart),
    eventEnd: card.eventEnd === null ? null : new Date(card.eventEnd),
    members: card.members ?? [],
  };
}

function dateOrder(left: ProjectCard, right: ProjectCard): number {
  return left.eventStart.getTime() - right.eventStart.getTime() || left.id.localeCompare(right.id);
}

/** «По недавнему» — по времени последнего открытия карточки; неоткрытые идут в порядке дат. */
function arranged(cards: ProjectCard[]): ProjectCard[] {
  if (sort === 'date') return [...cards].sort(dateOrder);
  return [...cards].sort(
    (left, right) => (opened[left.id] ?? 0) - (opened[right.id] ?? 0) || dateOrder(left, right),
  );
}

function persist(): void {
  writeCached(CACHE, {
    cards: state.cards,
    nextOffset: state.nextOffset,
    sort,
    opened,
  } satisfies Stored);
}

export function hydrateProjects(): void {
  const stored = readCached<Stored>(CACHE, CACHE_TTL.projects);
  if (stored && Array.isArray(stored.value.cards)) {
    sort = stored.value.sort === 'recent' ? 'recent' : 'date';
    opened = { ...stored.value.opened };
    emit({
      status: 'ready',
      cards: arranged(stored.value.cards.map(revive)),
      nextOffset: stored.value.nextOffset,
      error: null,
      sort,
    });
  }
}

export function clearProjects(): void {
  sort = 'date';
  opened = {};
  emit({ status: 'loading', cards: [], nextOffset: null, error: null, sort });
  dropCached(CACHE);
}

export function setProjectSort(next: ProjectSort): void {
  if (next === sort) return;
  sort = next;
  emit({ ...state, cards: arranged(state.cards), sort });
  persist();
}

export function markProjectOpened(id: string): void {
  opened[id] = Date.now();
  if (sort === 'recent') emit({ ...state, cards: arranged(state.cards) });
  persist();
}

export function projectById(id: string): ProjectCard | undefined {
  return state.cards.find((card) => card.id === id);
}

export function myRoleOf(id: string) {
  return projectById(id)?.myRole;
}

export function upsertProjectCard(project: Project): ProjectCard {
  const current = projectById(project.id);
  const card: ProjectCard = {
    ...project,
    previewUrls: current?.previewUrls ?? [],
    members: current?.members ?? [],
  };
  const exists = current !== undefined;
  if (!exists) opened[card.id] = Date.now();
  emit({
    ...state,
    status: 'ready',
    cards: arranged(
      exists
        ? state.cards.map((item) => (item.id === project.id ? card : item))
        : [...state.cards, card],
    ),
    error: null,
  });
  persist();
  return card;
}

export function adjustProjectCounts(
  id: string,
  delta: { members?: number; shared?: number },
): void {
  const card = projectById(id);
  if (!card) return;
  emit({
    ...state,
    cards: state.cards.map((item) =>
      item.id === id
        ? {
            ...item,
            memberCount: Math.max(0, item.memberCount + (delta.members ?? 0)),
            sharedCount: Math.max(0, item.sharedCount + (delta.shared ?? 0)),
          }
        : item,
    ),
  });
  persist();
}

export function setProjectContribution(id: string, contribution: Contribution): void {
  const card = projectById(id);
  if (!card || card.myContribution === contribution) return;
  emit({
    ...state,
    cards: state.cards.map((item) =>
      item.id === id ? { ...item, myContribution: contribution } : item,
    ),
  });
  persist();
}

export async function loadProjects(force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && readCached(CACHE, CACHE_TTL.projects)?.fresh) return;
  const token = currentToken();
  if (!token) {
    emit({ status: 'error', cards: [], nextOffset: null, error: new Error('not signed in'), sort });
    return;
  }
  inFlight = (async () => {
    if (state.cards.length === 0) emit({ ...state, status: 'loading', error: null });
    try {
      const page = await listProjects(token);
      emit({
        status: 'ready',
        cards: arranged(page.items),
        nextOffset: page.nextOffset,
        error: null,
        sort,
      });
      persist();
    } catch (error) {
      emit({ ...state, status: state.cards.length > 0 ? 'ready' : 'error', error });
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export async function loadProjectCard(projectId: ProjectId): Promise<ProjectCard> {
  const token = currentToken();
  if (!token) throw new Error('not signed in');
  const project = await apiGetProject(token, projectId);
  return upsertProjectCard(project);
}

export async function loadMoreProjects(): Promise<void> {
  if (inFlight) return inFlight;
  const token = currentToken();
  const offset = state.nextOffset;
  if (!token || offset === null) return;
  inFlight = (async () => {
    try {
      const page = await listProjects(token, { offset });
      const seen = new Set(state.cards.map((card) => card.id));
      emit({
        status: 'ready',
        cards: arranged([...state.cards, ...page.items.filter((card) => !seen.has(card.id))]),
        nextOffset: page.nextOffset,
        error: null,
        sort,
      });
      persist();
    } catch (error) {
      emit({ ...state, error });
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export async function createProject(input: {
  title: string;
  description?: string;
  eventStart: string;
  eventEnd?: string | null;
  storage?: number;
}): Promise<ProjectCard> {
  const token = currentToken();
  if (!token) throw new Error('not signed in');
  const project = await apiCreateProject(token, input);
  const card: ProjectCard = { ...project, previewUrls: [], members: [] };
  opened[card.id] = Date.now();
  emit({ ...state, status: 'ready', cards: arranged([...state.cards, card]), error: null });
  persist();
  return card;
}

export async function updateProject(
  id: string,
  patch: {
    title?: string;
    description?: string;
    eventStart?: string;
    eventEnd?: string | null;
  },
): Promise<ProjectCard> {
  const token = currentToken();
  if (!token) throw new Error('not signed in');
  const project: Project = await apiUpdateProject(token, id, patch);
  const current = projectById(id);
  const card: ProjectCard = {
    ...project,
    previewUrls: current?.previewUrls ?? [],
    members: current?.members ?? [],
  };
  emit({
    ...state,
    status: 'ready',
    cards: arranged(state.cards.map((item) => (item.id === id ? card : item))),
    error: null,
  });
  persist();
  return card;
}

export async function deleteProject(id: string): Promise<void> {
  const token = currentToken();
  if (!token) throw new Error('not signed in');
  await apiDeleteProject(token, id);
  emit({ ...state, cards: state.cards.filter((card) => card.id !== id), error: null });
  persist();
  for (const listener of deletedListeners) listener(id);
}

onSignOut(clearProjects);
