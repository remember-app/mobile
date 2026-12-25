import { requireNativeModule } from 'expo';
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';

export type DeviceAssetKind = 'photo' | 'video';

export type DeviceAsset = {
  id: string;
  uri: string;
  fileName: string;
  kind: DeviceAssetKind;
  width: number;
  height: number;
  duration: number;
  createdAt: string;
  /** Лайк из списка; null — система его в списке не отдала. */
  favorite: boolean | null;
};

export type DeviceDates = { after: number; before: number };

export type LocalMedia = {
  uri: string;
  /** Адрес быстрого системного предпросмотра, отдельно от полного файла. */
  previewUri: string;
  fileName: string;
  kind: DeviceAssetKind;
  sizeBytes: number;
  capturedAt: string | null;
  durationSeconds: number | null;
};

export async function mediaPermission(): Promise<boolean> {
  const permission = await MediaLibrary.requestPermissionsAsync(false);
  return permission.granted;
}

export async function listDeviceAssets(
  after?: string,
  first = 60,
  mediaTypes: DeviceAssetKind[] = ['photo', 'video'],
  dates?: DeviceDates,
): Promise<{ assets: DeviceAsset[]; next: string | null }> {
  const page = await MediaLibrary.getAssetsAsync({
    mediaType: mediaTypes,
    sortBy: [['creationTime', false]],
    first,
    ...(after === undefined ? {} : { after }),
    ...(dates === undefined ? {} : { createdAfter: dates.after, createdBefore: dates.before }),
  });
  const assets = page.assets.flatMap((raw): DeviceAsset[] => {
    const asset = raw as typeof raw & { isFavorite?: boolean; isLocallyAvailable?: boolean };
    const kind =
      asset.mediaType === 'video' ? 'video' : asset.mediaType === 'photo' ? 'photo' : null;
    if (!kind) return [];
    return [
      {
        id: asset.id,
        uri: asset.uri,
        fileName: asset.filename,
        kind,
        width: asset.width,
        height: asset.height,
        duration: asset.duration,
        createdAt: new Date(asset.creationTime).toISOString(),
        favorite: typeof asset.isFavorite === 'boolean' ? asset.isFavorite : null,
      },
    ];
  });
  return { assets, next: page.hasNextPage ? page.endCursor : null };
}

export async function assetIsFavorite(id: string): Promise<boolean> {
  const info = await MediaLibrary.getAssetInfoAsync(id, { shouldDownloadFromNetwork: false });
  return info.isFavorite ?? false;
}

const EXIF_DATE = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;
const EXIF_ZONE = /^[+-]\d{2}:\d{2}$/;

/** Теги приходят вложенными в разделы (`{Exif}`, `{TIFF}`), поэтому ищем на двух уровнях. */
function exifValue(exif: Record<string, unknown>, name: string): unknown {
  if (name in exif) return exif[name];
  for (const value of Object.values(exif)) {
    if (value && typeof value === 'object' && name in (value as Record<string, unknown>)) {
      return (value as Record<string, unknown>)[name];
    }
  }
  return undefined;
}

/** Дата съёмки из EXIF — то же, что потом возьмёт сервер из самого файла, вместе с её поясом. */
function exifCaptured(exif: unknown): Date | null {
  if (!exif || typeof exif !== 'object') return null;
  const tags = exif as Record<string, unknown>;
  const zone = exifValue(tags, 'OffsetTimeOriginal') ?? exifValue(tags, 'OffsetTime');
  const shift = typeof zone === 'string' ? zone.trim() : '';
  for (const key of ['DateTimeOriginal', 'DateTimeDigitized', 'DateTime']) {
    const value = exifValue(tags, key);
    const match = typeof value === 'string' ? EXIF_DATE.exec(value.trim()) : null;
    if (!match) continue;
    const [, year, month, day, hour, minute, second] = match;
    if (EXIF_ZONE.test(shift)) {
      return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${shift}`);
    }
    return new Date(+year, +month - 1, +day, +hour, +minute, +second);
  }
  return null;
}

type ProgressListener = (progress: number) => void;
const progressListeners = new Map<string, Set<ProgressListener>>();
let progressSubscribed = false;

function subscribeProgress(): void {
  if (progressSubscribed) return;
  progressSubscribed = true;
  try {
    const native = requireNativeModule('ExpoMediaLibrary') as {
      addListener?: (
        name: string,
        listener: (event: { id: string; progress: number }) => void,
      ) => unknown;
    };
    native.addListener?.('assetProgress', (event) => {
      for (const listener of progressListeners.get(event.id) ?? []) listener(event.progress);
    });
  } catch (error) {
    console.warn('photo-library download progress is unavailable:', error);
  }
}

function trackProgress(id: string, listener: ProgressListener): () => void {
  subscribeProgress();
  let listeners = progressListeners.get(id);
  if (!listeners) {
    listeners = new Set();
    progressListeners.set(id, listeners);
  }
  listeners.add(listener);
  return () => {
    const current = progressListeners.get(id);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) progressListeners.delete(id);
  };
}

export function watchAssetProgress(id: string, listener: ProgressListener): () => void {
  return trackProgress(id, listener);
}

/** Видео лежит только в iCloud: локального файла для чтения ещё нет. */
export async function deviceAssetInCloud(id: string): Promise<boolean> {
  const info = await MediaLibrary.getAssetInfoAsync(id, { shouldDownloadFromNetwork: false });
  return info.isNetworkAsset === true || !info.localUri;
}

export type AssetStreamStart = { id: string; uri: string };
export type AssetStreamState = { receivedBytes: number; done: boolean; error: string | null };

type NativeStreamEvent = { id: string; receivedBytes: number; done: boolean; error: string };
type NativeLibrary = {
  startAssetStreamAsync?: (assetId: string, fileName: string) => Promise<AssetStreamStart>;
  cancelAssetStream?: (streamId: string) => void;
  addListener?: (name: string, listener: (event: unknown) => void) => unknown;
};

const streamStates = new Map<string, AssetStreamState>();
const streamWatchers = new Map<string, Set<(state: AssetStreamState) => void>>();
let streamSubscribed = false;

function nativeLibrary(): NativeLibrary {
  return requireNativeModule('ExpoMediaLibrary') as NativeLibrary;
}

function subscribeStreamEvents(): void {
  if (streamSubscribed) return;
  streamSubscribed = true;
  try {
    nativeLibrary().addListener?.('assetStream', (raw) => {
      const event = raw as NativeStreamEvent;
      const state: AssetStreamState = {
        receivedBytes: event.receivedBytes,
        done: event.done,
        error: event.error || null,
      };
      streamStates.set(event.id, state);
      for (const listener of streamWatchers.get(event.id) ?? []) listener(state);
      if (event.done) streamWatchers.delete(event.id);
    });
  } catch (error) {
    console.warn('photo-library asset streaming is unavailable:', error);
  }
}

export async function startAssetStream(
  assetId: string,
  fileName: string,
): Promise<AssetStreamStart> {
  subscribeStreamEvents();
  const native = nativeLibrary();
  if (!native.startAssetStreamAsync)
    throw new Error('photo-library asset streaming is unavailable');
  const started = await native.startAssetStreamAsync(assetId, fileName);
  if (!streamStates.has(started.id)) {
    streamStates.set(started.id, { receivedBytes: 0, done: false, error: null });
  }
  return started;
}

export function assetStreamState(id: string): AssetStreamState | null {
  return streamStates.get(id) ?? null;
}

export function watchAssetStream(
  id: string,
  listener: (state: AssetStreamState) => void,
): () => void {
  let watchers = streamWatchers.get(id);
  if (!watchers) {
    watchers = new Set();
    streamWatchers.set(id, watchers);
  }
  watchers.add(listener);
  const known = streamStates.get(id);
  if (known) listener(known);
  return () => {
    watchers?.delete(listener);
    if (watchers?.size === 0) streamWatchers.delete(id);
  };
}

export function cancelAssetStream(id: string): void {
  try {
    nativeLibrary().cancelAssetStream?.(id);
  } catch (error) {
    console.warn(`asset stream ${id} could not be cancelled:`, error);
  }
  streamStates.delete(id);
}

export async function resolveDeviceAsset(
  id: string,
  onProgress?: (progress: number) => void,
): Promise<LocalMedia> {
  const stop = onProgress ? trackProgress(id, onProgress) : undefined;
  try {
    const info = await MediaLibrary.getAssetInfoAsync(id, { shouldDownloadFromNetwork: true });
    if (!info.localUri) throw new Error(`asset ${id} has no local file`);
    const kind = info.mediaType === 'video' ? 'video' : info.mediaType === 'photo' ? 'photo' : null;
    if (!kind) throw new Error(`asset ${id} is not a photo or a video`);
    const captured = kind === 'photo' ? exifCaptured(info.exif) : null;
    return {
      uri: info.localUri,
      previewUri: info.uri,
      fileName: info.filename,
      kind,
      sizeBytes: new File(info.localUri).size,
      capturedAt: (captured ?? new Date(info.creationTime)).toISOString(),
      durationSeconds: kind === 'video' ? info.duration : null,
    };
  } finally {
    stop?.();
  }
}
