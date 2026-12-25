import { AppState } from 'react-native';

export function isAppActive(): boolean {
  return AppState.currentState === 'active';
}

export function watchAppActive(listener: (active: boolean) => void): () => void {
  const subscription = AppState.addEventListener('change', (state) => {
    listener(state === 'active');
  });
  return () => subscription.remove();
}

export function onAppActive(listener: () => void): () => void {
  return watchAppActive((active) => {
    if (active) listener();
  });
}
