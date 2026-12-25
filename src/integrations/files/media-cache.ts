import { Directory, File, FileMode, Paths } from 'expo-file-system';

import {
  createDownloadQueue,
  DOWNLOAD_PRIORITY,
  type DownloadLane,
  PreemptedError,
} from './download-queue';

export { DOWNLOAD_PRIORITY } from './download-queue';

export type MediaScope = 'avatars' | 'system' | 'music' | 'misc';
type Lane = DownloadLane;

export type MediaFile = {
  id: string;
  ext: string;
  group: string | null;
  scope?: MediaScope;
  lane?: Lane;
  priority?: number;
};

export type MediaUsage = {
  total: number;
  projects: { id: string; bytes: number }[];
  other: { id: MediaScope; bytes: number }[];
};

export type DownloadPhase = 'queued' | 'downloading' | 'done' | 'failed';
export type DownloadState = { phase: DownloadPhase; progress: number | null };

const OTHER = 'other';
const SCOPES: MediaScope[] = ['avatars', 'system', 'music', 'misc'];
const LIMITS: Record<Lane, number> = { image: 6, video: 1, other: 2 };
const MAX_BYTES = 600 * 1024 * 1024;
const TIMEOUT_MS = 25_000;
const root = () => new Directory(Paths.document, 'media');
const validId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const isProject = (group: string | null): group is string => !!group && validId(group);
const folderOf = (group: string | null, scope: MediaScope = 'misc') =>
  isProject(group) ? new Directory(root(), group) : new Directory(root(), OTHER, scope);
const versionFile = () => new File(root(), '.variant-v2');

function resetOldCache(): void {
  try {
    if (versionFile().exists) return;
    const folder = root();
    if (folder.exists) folder.delete();
    folder.create({ intermediates: true, idempotent: true });
    versionFile().create();
  } catch (error) {
    console.warn('old media cache could not be cleared:', error);
  }
}

resetOldCache();

const cleared = new Set<() => void>();

export function onCacheCleared(listener: () => void): () => void {
  cleared.add(listener);
  return () => {
    cleared.delete(listener);
  };
}

export function urlKey(url: string): { id: string; ext: string } | null {
  if (!/^https?:/i.test(url)) return null;
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const id = parts.at(-1);
    const ext = parts.at(-2);
    if (!id || !ext || !validId(id) || !/^[a-z0-9]+$/i.test(ext)) return null;
    return { id: id.toLowerCase(), ext: ext.toLowerCase() };
  } catch {
    return null;
  }
}

const laneOf = (ext: string): Lane => (ext === 'mp4' ? 'video' : ext === 'm4a' ? 'other' : 'image');

function fileOf(file: MediaFile): File | null {
  if (!validId(file.id) || !/^[a-z0-9]+$/i.test(file.ext)) return null;
  return new File(folderOf(file.group, file.scope), `${file.id}.${file.ext}`);
}

function partOf(file: MediaFile): File | null {
  if (!validId(file.id) || !/^[a-z0-9]+$/i.test(file.ext)) return null;
  return new File(folderOf(file.group, file.scope), `${file.id}.${file.ext}.part`);
}

function cacheKeyOf(file: MediaFile): string | null {
  const target = fileOf(file);
  return target?.uri ?? null;
}

export function downloadKeyOf(file: MediaFile): string | null {
  return cacheKeyOf(file);
}

export function urlDownloadKey(
  url: string | null | undefined,
  group: string | null,
  scope: MediaScope = 'misc',
): string | null {
  if (!url) return null;
  const key = urlKey(url);
  return key ? cacheKeyOf({ ...key, group, scope }) : null;
}

const downloadStates = new Map<string, DownloadState>();
const downloadListeners = new Set<() => void>();

function publishDownload(key: string, next: DownloadState): void {
  const current = downloadStates.get(key);
  if (current?.phase === next.phase && current.progress === next.progress) return;
  downloadStates.set(key, next);
  for (const listener of downloadListeners) listener();
}

function forgetDownload(key: string): void {
  if (!downloadStates.delete(key)) return;
  for (const listener of downloadListeners) listener();
}

export function downloadState(key: string | null): DownloadState | null {
  return key ? (downloadStates.get(key) ?? null) : null;
}

export function subscribeDownloads(listener: () => void): () => void {
  downloadListeners.add(listener);
  return () => {
    downloadListeners.delete(listener);
  };
}

export function cachedFile(file: MediaFile): string | null {
  const target = fileOf(file);
  try {
    return target?.exists ? target.uri : null;
  } catch (error) {
    console.warn(`cached media ${file.id} could not be read:`, error);
    return null;
  }
}

export function cachedUrl(
  url: string,
  group: string | null,
  scope: MediaScope = 'misc',
): string | null {
  const key = urlKey(url);
  return key ? cachedFile({ ...key, group, scope }) : null;
}

function folderReady(group: string | null, scope: MediaScope): Directory {
  const folder = folderOf(group, scope);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  return folder;
}

export async function cacheLocalFile(
  sourceUri: string,
  name: string,
  group: string | null,
  scope: MediaScope = 'misc',
): Promise<string> {
  const folder = folderReady(group, scope);
  const target = new File(folder, name);
  await new File(sourceUri).copy(target, { overwrite: true });
  return target.uri;
}

const queue = createDownloadQueue(LIMITS);

const TRIM_CHUNK = 80;

// Занятое место ведём счётчиком: обход папки дорогой и нужен только когда пора подрезать.
let knownBytes: number | null = null;
let unwalkedBytes = 0;
let measuring = false;
let trimming = false;

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function sizeOf(file: File): number {
  try {
    return file.info().size ?? 0;
  } catch {
    // the file vanished right after being written
    return 0;
  }
}

type CacheEntry = { file: File; size: number; at: number };

/** Обход идёт кусками между кадрами: папка кеша целиком вешает анимацию. */
async function collect(): Promise<CacheEntry[]> {
  const files: File[] = [];
  const folders = [root()];
  while (folders.length > 0) {
    const folder = folders.pop();
    if (!folder) break;
    for (const entry of folder.list()) {
      if (entry instanceof Directory) folders.push(entry);
      else if (entry instanceof File) files.push(entry);
    }
    await yieldToUi();
  }
  const entries: CacheEntry[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file) continue;
    const info = file.info();
    entries.push({ file, size: info.size ?? 0, at: info.modificationTime ?? 0 });
    if (index % TRIM_CHUNK === TRIM_CHUNK - 1) await yieldToUi();
  }
  return entries;
}

function noteWritten(size: number): void {
  if (knownBytes === null) {
    unwalkedBytes += size;
    if (!measuring) void measure();
    return;
  }
  knownBytes += size;
  if (knownBytes > MAX_BYTES) void trimCache();
}

/** Первый за сессию обход: дальше объём ведёт счётчик. */
// ponytail: файл, записанный во время обхода, может посчитаться дважды — запас в пару файлов.
async function measure(): Promise<void> {
  if (measuring) return;
  measuring = true;
  unwalkedBytes = 0;
  try {
    const entries = await collect();
    knownBytes = entries.reduce((sum, entry) => sum + entry.size, 0) + unwalkedBytes;
    unwalkedBytes = 0;
    if (knownBytes > MAX_BYTES) void trimCache();
  } catch (error) {
    console.warn('media cache could not be measured:', error);
  } finally {
    measuring = false;
  }
}

async function trimCache(): Promise<void> {
  if (trimming) return;
  trimming = true;
  try {
    if (!root().exists) return;
    const entries = await collect();
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    knownBytes = total;
    if (total <= MAX_BYTES) return;
    entries.sort((left, right) => left.at - right.at);
    for (const entry of entries) {
      if (total <= MAX_BYTES) break;
      try {
        entry.file.delete();
        forgetDownload(entry.file.uri);
        total -= entry.size;
        knownBytes = total;
      } catch (error) {
        console.warn(`old media ${entry.file.name} could not be deleted:`, error);
      }
    }
  } catch (error) {
    console.warn('media cache could not be trimmed:', error);
  } finally {
    trimming = false;
  }
}

type DownloadProgress = { bytesWritten: number; totalBytes: number };

// Видео качаем кусками, чтобы оборванная загрузка не пропадала: файл остаётся
// на диске, и следующий заход просит у сервера остаток с того же байта.
const CHUNK_BYTES = 4 * 1024 * 1024;

async function downloadResumable(
  url: string,
  part: File,
  signal: AbortSignal,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<void> {
  for (;;) {
    if (signal.aborted) throw new PreemptedError();
    if (!part.exists) part.create({ intermediates: true });
    const offset = part.size;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers: { Range: `bytes=${offset}-${offset + CHUNK_BYTES - 1}` },
        signal: controller.signal,
      });
      if (response.status === 416) {
        const match = /^bytes\s+\*\/(\d+)/i.exec(response.headers.get('content-range') ?? '');
        const total = match ? Number(match[1]) : null;
        if (total !== null && offset === total) return;
        if (total !== null && offset > total) {
          part.create({ intermediates: true, overwrite: true });
          continue;
        }
        throw new Error(`storage refused a range at ${offset}: ${response.status}`);
      }
      if (!response.ok) throw new Error(`storage refused a download: ${response.status}`);
      let start = offset;
      let total: number | null = null;
      if (response.status === 206) {
        const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(
          response.headers.get('content-range') ?? '',
        );
        if (!match) throw new Error('storage returned a range without bounds');
        start = Number(match[1]);
        total = match[3] === '*' ? null : Number(match[3]);
        if (start !== offset)
          throw new Error(`storage returned a range from ${start}, wanted ${offset}`);
      } else {
        start = 0;
        const length = Number(response.headers.get('content-length'));
        total = Number.isFinite(length) && length > 0 ? length : null;
        part.create({ intermediates: true, overwrite: true });
      }
      const body = new Uint8Array(await response.arrayBuffer());
      if (body.byteLength === 0) throw new Error('storage returned an empty chunk');
      const handle = part.open(FileMode.ReadWrite);
      try {
        handle.offset = start;
        await handle.writeBytes(body);
      } finally {
        handle.close();
      }
      const written = start + body.byteLength;
      onProgress?.({ bytesWritten: written, totalBytes: total ?? -1 });
      if (total !== null && written >= total) return;
      if (total === null && body.byteLength < CHUNK_BYTES) return;
    } catch (error) {
      if (signal.aborted) throw new PreemptedError();
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
}

function dropPart(part: File): void {
  try {
    if (part.exists) part.delete();
  } catch {
    // the half-file was already gone
  }
}

export function keepFile(
  file: MediaFile,
  resolveUrl: (fresh: boolean) => Promise<string | null>,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<string | null> {
  const key = cacheKeyOf(file);
  if (!key) return Promise.resolve(null);
  const known = cachedFile(file);
  if (known) {
    publishDownload(key, { phase: 'done', progress: 1 });
    return Promise.resolve(known);
  }
  const lane = file.lane ?? laneOf(file.ext);
  const resumable = lane === 'video';
  const current = downloadStates.get(key);
  if (!current || current.phase === 'done' || current.phase === 'failed') {
    publishDownload(key, { phase: 'queued', progress: null });
  }
  const report = (progress: DownloadProgress) => {
    const share =
      progress.totalBytes > 0 ? Math.min(1, progress.bytesWritten / progress.totalBytes) : null;
    publishDownload(key, { phase: 'downloading', progress: share });
    onProgress?.(progress);
  };
  const preempted = (): PreemptedError => {
    publishDownload(key, { phase: 'queued', progress: null });
    return new PreemptedError();
  };
  return queue.enqueue(key, lane, file.priority ?? DOWNLOAD_PRIORITY.background, async (signal) => {
    const cached = cachedFile(file);
    if (cached) {
      publishDownload(key, { phase: 'done', progress: 1 });
      return cached;
    }
    const target = fileOf(file);
    const part = partOf(file);
    if (!target || !part) {
      publishDownload(key, { phase: 'failed', progress: null });
      return null;
    }
    folderReady(file.group, file.scope ?? 'misc');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal.aborted) throw preempted();
      const url = await resolveUrl(attempt > 0);
      if (!url) {
        publishDownload(key, { phase: 'failed', progress: null });
        return null;
      }
      if (signal.aborted) throw preempted();
      publishDownload(key, { phase: 'downloading', progress: 0 });
      try {
        if (resumable) {
          await downloadResumable(url, part, signal, report);
        } else {
          const controller = new AbortController();
          const abort = () => controller.abort();
          signal.addEventListener('abort', abort, { once: true });
          const timer = setTimeout(abort, TIMEOUT_MS);
          try {
            await File.downloadFileAsync(url, part, {
              idempotent: true,
              signal: controller.signal,
              onProgress: report,
            });
          } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
          }
        }
        await part.move(target, { overwrite: true });
        noteWritten(sizeOf(target));
        publishDownload(key, { phase: 'done', progress: 1 });
        return target.uri;
      } catch (error) {
        if (signal.aborted) {
          if (!resumable) dropPart(part);
          throw preempted();
        }
        if (attempt === 1) console.warn(`media ${file.id} was not kept:`, error);
        if (!resumable || (part.exists && part.size === 0)) dropPart(part);
      }
    }
    publishDownload(key, { phase: 'failed', progress: null });
    return null;
  });
}

export function keepUrl(
  url: string,
  group: string | null,
  scope: MediaScope = 'misc',
  priority: number = DOWNLOAD_PRIORITY.background,
): Promise<string | null> {
  const key = urlKey(url);
  if (!key) return Promise.resolve(null);
  return keepFile({ ...key, group, scope, priority }, () => Promise.resolve(url));
}

async function sumFiles(directory: Directory): Promise<number> {
  let bytes = 0;
  const entries = directory.list();
  for (let index = 0; index < entries.length; index += 1) {
    const file = entries[index];
    if (file instanceof File) bytes += file.size ?? 0;
    if (index % TRIM_CHUNK === TRIM_CHUNK - 1) await yieldToUi();
  }
  return bytes;
}

function forgetKnownBytes(): void {
  knownBytes = null;
  unwalkedBytes = 0;
}

function forgetDownloadsUnder(prefix: string): void {
  let removed = false;
  const withSlash = prefix.endsWith('/') ? prefix : `${prefix}/`;
  for (const key of downloadStates.keys()) {
    if (key.startsWith(withSlash)) {
      downloadStates.delete(key);
      removed = true;
    }
  }
  if (removed) for (const listener of downloadListeners) listener();
}

export function clearMediaGroup(group: string | null): void {
  const folder = isProject(group) ? new Directory(root(), group) : new Directory(root(), OTHER);
  try {
    if (folder.exists) folder.delete();
  } catch (error) {
    console.warn(`media group ${group ?? OTHER} could not be cleared:`, error);
  }
  forgetDownloadsUnder(folder.uri);
  forgetKnownBytes();
  for (const listener of cleared) listener();
}

export async function mediaCacheUsage(): Promise<MediaUsage> {
  const projects: { id: string; bytes: number }[] = [];
  const other = new Map<MediaScope, number>();
  let total = 0;
  const addOther = (scope: MediaScope, bytes: number) => {
    if (bytes <= 0) return;
    other.set(scope, bytes);
    total += bytes;
  };
  try {
    if (!root().exists) return { total, projects, other: [] };
    for (const entry of root().list()) {
      await yieldToUi();
      if (!(entry instanceof Directory)) continue;
      if (entry.name === OTHER) {
        for (const child of entry.list()) {
          await yieldToUi();
          if (child instanceof Directory) {
            const scope = SCOPES.includes(child.name as MediaScope)
              ? (child.name as MediaScope)
              : 'misc';
            addOther(scope, await sumFiles(child));
          } else if (child instanceof File) {
            addOther('misc', child.size ?? 0);
          }
        }
        continue;
      }
      const bytes = await sumFiles(entry);
      if (bytes > 0) {
        projects.push({ id: entry.name, bytes });
        total += bytes;
      }
    }
  } catch (error) {
    console.warn('media cache could not be measured:', error);
  }
  projects.sort((left, right) => right.bytes - left.bytes);
  const scopes = [...other.entries()].map(([id, bytes]) => ({ id, bytes }));
  scopes.sort((left, right) => right.bytes - left.bytes);
  return { total, projects, other: scopes };
}

export function clearMediaCache(): void {
  try {
    if (root().exists) root().delete();
    resetOldCache();
  } catch (error) {
    console.warn('media cache could not be cleared:', error);
  }
  downloadStates.clear();
  for (const listener of downloadListeners) listener();
  forgetKnownBytes();
  for (const listener of cleared) listener();
}
