import {
  currentToken,
  onSignOut,
  refreshSession,
  requireToken,
} from '@/functionality/auth/session';
import { removeAvatar as apiRemoveAvatar, getAvatar, setAvatar } from '@/integrations/api';
import type { MediaId } from '@/types/id';

import { CACHE_TTL, readCached, writeCached } from '../cache';
import { uploadFileOnce } from '../upload/single';

export type AvatarState = {
  url: string | null;
  status: 'idle' | 'loading' | 'error';
};

const KEY = 'avatar';
const kept = readCached<{ url: string | null }>(KEY, CACHE_TTL.avatar);
let state: AvatarState = { url: kept?.value.url ?? null, status: 'idle' };
const listeners = new Set<() => void>();

export const avatarState = (): AvatarState => state;

export const subscribeAvatar = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(next: AvatarState): void {
  state = next;
  for (const listener of listeners) listener();
}

let loading: Promise<void> | null = null;

export function loadAvatar(force = false): Promise<void> {
  if (loading) return loading;
  if (!force && readCached(KEY, CACHE_TTL.avatar)?.fresh) return Promise.resolve();
  loading = fetchAvatar().finally(() => {
    loading = null;
  });
  return loading;
}

async function fetchAvatar(): Promise<void> {
  const value = currentToken();
  if (!value) {
    emit({ url: null, status: 'idle' });
    return;
  }
  if (state.url === null) emit({ ...state, status: 'loading' });
  try {
    const { url } = await getAvatar(value);
    emit({ url, status: 'idle' });
    writeCached(KEY, { url });
  } catch {
    emit({ url: state.url, status: state.url ? 'idle' : 'error' });
  }
}

export async function uploadAvatar(uri: string, fileName: string): Promise<void> {
  const value = requireToken();
  const mediaId = await uploadFileOnce(value, 'photo', uri, fileName);
  await applyAvatar(mediaId);
}

export async function applyAvatar(mediaId: MediaId): Promise<void> {
  const value = requireToken();
  const { url } = await setAvatar(value, mediaId);
  emit({ url, status: 'idle' });
  writeCached(KEY, { url });
  await refreshSession(true);
}

export async function removeAvatar(): Promise<void> {
  await apiRemoveAvatar(requireToken());
  emit({ url: null, status: 'idle' });
  writeCached(KEY, { url: null });
  await refreshSession(true);
}

onSignOut(() => {
  emit({ url: null, status: 'idle' });
});
