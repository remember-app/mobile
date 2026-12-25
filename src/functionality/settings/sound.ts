import { readSecret, writeSecret } from '@/integrations/secure';

const KEY = 'video-muted';

let muted = false;
const listeners = new Set<() => void>();

export const videoMutedState = (): boolean => muted;

export function subscribeVideoMuted(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function apply(next: boolean): void {
  if (muted === next) return;
  muted = next;
  for (const listener of listeners) listener();
}

export async function hydrateVideoMuted(): Promise<void> {
  const saved = await readSecret(KEY).catch(() => null);
  if (saved === '1') apply(true);
  else if (saved === '0') apply(false);
}

export function setVideoMuted(next: boolean): void {
  apply(next);
  void writeSecret(KEY, next ? '1' : '0').catch((error) => {
    console.warn('video mute state could not be saved:', error);
  });
}
