import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

export const DEV_REFRESH_MARK = 'Fast Refresh - Update done';

export type AppInfo = {
  version: string | null;
  build: string | null;
  /** Дата последнего обновления: OTA в сборке или Fast Refresh при разработке. */
  updatedAt: Date | null;
  platform: string;
  osVersion: string;
};

type Timeline = {
  timeOrigin?: number;
  now?: () => number;
  getEntriesByName?: (name: string, type?: string) => readonly { startTime?: number }[];
};

const loadedAt = new Date();

function lastDevRefreshAt(): Date | null {
  if (!__DEV__) return null;
  const timeline = (globalThis as { performance?: Timeline }).performance;
  const entries = timeline?.getEntriesByName?.(DEV_REFRESH_MARK, 'mark');
  const last = entries?.[entries.length - 1];
  if (!last || typeof last.startTime !== 'number') return null;
  const origin =
    typeof timeline?.timeOrigin === 'number'
      ? timeline.timeOrigin
      : Date.now() - (timeline?.now?.() ?? 0);
  return new Date(origin + last.startTime);
}

export function appInfo(): AppInfo {
  const config = Constants.expoConfig;
  const platform = Constants.platform;
  const build =
    Platform.OS === 'ios'
      ? (platform?.ios?.buildNumber ?? config?.ios?.buildNumber ?? null)
      : Platform.OS === 'android'
        ? platform?.android?.versionCode != null
          ? String(platform.android.versionCode)
          : config?.android?.versionCode != null
            ? String(config.android.versionCode)
            : null
        : null;
  const released =
    Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.createdAt ? Updates.createdAt : null;
  const refreshed = lastDevRefreshAt();
  const dev = refreshed && refreshed.getTime() > loadedAt.getTime() ? refreshed : loadedAt;
  return {
    version: config?.version ?? null,
    build,
    updatedAt: released ?? (__DEV__ ? dev : null),
    platform: Platform.OS,
    osVersion: String(Platform.Version),
  };
}
