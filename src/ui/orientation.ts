import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';

const PORTRAIT = ScreenOrientation.OrientationLock.PORTRAIT_UP;

/** Всё приложение — портрет; горизонталь разрешена только полноэкранному просмотрщику файлов. */
export function lockPortrait(): void {
  void ScreenOrientation.lockAsync(PORTRAIT).catch((error) => {
    console.warn('portrait orientation could not be locked:', error);
  });
}

export function useViewerRotation(): void {
  useEffect(() => {
    void ScreenOrientation.unlockAsync().catch((error) => {
      console.warn('rotation could not be enabled:', error);
    });
    return lockPortrait;
  }, []);
}
