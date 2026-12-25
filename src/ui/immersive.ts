import { useEffect, useSyncExternalStore } from 'react';

let count = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const active = (): boolean => count > 0;

/** Полноэкранный просмотр: на время его показа оболочка экрана убирает служебные полосы. */
export function useImmersive(): void {
  useEffect(() => {
    count += 1;
    notify();
    return () => {
      count -= 1;
      notify();
    };
  }, []);
}

export function useImmersiveActive(): boolean {
  return useSyncExternalStore(subscribe, active, active);
}
