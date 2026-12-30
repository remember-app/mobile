import { onSignOut, refreshSession, requireToken } from '@/functionality/auth/session';
import {
  acceptInvite as apiAcceptInvite,
  checkInvite as apiCheckInvite,
  createAppInvite as apiCreateAppInvite,
  getProjectInvite,
  rotateProjectInvite,
} from '@/integrations/api';
import { readCache, removeCache, writeCache } from '@/integrations/files/cache';
import type { AppInvite, JoinResult, ProjectInvite, Role } from '@/models';
import type { ProjectId } from '@/types/id';

import { CACHE_TTL, dropCached, readCached, writeCached } from '../cache';
import { upsertProjectCard } from './projects';

export type InviteState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  invite: ProjectInvite | null;
  error: unknown;
};

const EMPTY: InviteState = { status: 'idle', invite: null, error: null };
const states = new Map<ProjectId, InviteState>();
const cacheName = (projectId: ProjectId) => `invite-${projectId}`;

const PENDING_KEY = 'pending-invite';
const storedInvite = readCache<string>(PENDING_KEY);
let pending: string | null =
  typeof storedInvite === 'string' && /^[0-9A-Z]{6}$/.test(storedInvite) ? storedInvite : null;

export function stashInvite(token: string): void {
  pending = token;
  writeCache(PENDING_KEY, token);
}

export function pendingInvite(): string | null {
  return pending;
}

export function clearPendingInvite(): void {
  pending = null;
  removeCache(PENDING_KEY);
}
const listeners = new Set<() => void>();

export const inviteState = (projectId: ProjectId): InviteState => states.get(projectId) ?? EMPTY;

export const subscribeInvites = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(projectId: ProjectId, next: InviteState): void {
  states.set(projectId, next);
  for (const listener of listeners) listener();
}

export function clearInvites(): void {
  for (const projectId of states.keys()) dropCached(cacheName(projectId));
  states.clear();
  for (const listener of listeners) listener();
}

export function hydrateInvite(projectId: ProjectId): void {
  const stored = readCached<ProjectInvite>(cacheName(projectId), CACHE_TTL.invite);
  if (!stored) return;
  emit(projectId, { status: 'ready', invite: stored.value, error: null });
}

export async function loadInvite(projectId: ProjectId, force = false): Promise<ProjectInvite> {
  if (inviteState(projectId).status === 'idle') hydrateInvite(projectId);
  const cached = readCached<ProjectInvite>(cacheName(projectId), CACHE_TTL.invite);
  if (cached && !force && cached.fresh) return cached.value;
  if (inviteState(projectId).status !== 'ready') {
    emit(projectId, { ...inviteState(projectId), status: 'loading', error: null });
  }
  try {
    const invite = await getProjectInvite(requireToken(), projectId);
    emit(projectId, { status: 'ready', invite, error: null });
    writeCached(cacheName(projectId), invite);
    return invite;
  } catch (error) {
    const keep = inviteState(projectId).invite;
    emit(projectId, {
      ...inviteState(projectId),
      status: keep ? 'ready' : 'error',
      error,
    });
    throw error;
  }
}

export async function rotateInvite(
  projectId: ProjectId,
  input: { role?: Role; maxUses?: number | null } = {},
): Promise<ProjectInvite> {
  emit(projectId, { ...inviteState(projectId), status: 'loading', error: null });
  try {
    const invite = await rotateProjectInvite(requireToken(), projectId, input);
    emit(projectId, { status: 'ready', invite, error: null });
    writeCached(cacheName(projectId), invite);
    return invite;
  } catch (error) {
    emit(projectId, { ...inviteState(projectId), status: 'error', error });
    throw error;
  }
}

export async function createAppInvite(
  input: { maxUses?: number | null; expiresAt?: string | null } = {},
): Promise<AppInvite> {
  return apiCreateAppInvite(requireToken(), input);
}

export async function checkInvite(inviteToken: string): Promise<void> {
  await apiCheckInvite(inviteToken);
}

export async function acceptInvite(inviteToken: string): Promise<JoinResult> {
  const result = await apiAcceptInvite(requireToken(), inviteToken);
  if ('project' in result) upsertProjectCard(result.project);
  else await refreshSession(true);
  return result;
}

onSignOut(clearInvites);
