import { File } from 'expo-file-system';

import { currentToken, onSignOut } from '@/functionality/auth/session';
import { forgetItem, loadItem } from '@/functionality/media/gallery';
import { onProjectDeleted } from '@/functionality/project/projects';
import {
  cancelUpload,
  completeUpload,
  isApiError,
  keepDuplicate as keepUploadDuplicate,
  listUploads,
  resumeUpload,
  startUpload,
} from '@/integrations/api';
import { onCacheCleared } from '@/integrations/files/media-cache';
import { type FilePart, readFilePart } from '@/integrations/files/parts';
import {
  clearUploadPreviews,
  removeUploadPreview,
  saveUploadPreview,
  uploadPreviewUri,
} from '@/integrations/files/upload-preview';
import {
  cancelAssetStream,
  resolveDeviceAsset,
  watchAssetProgress,
  watchAssetStream,
} from '@/integrations/media-library';
import { putPart, StorageError } from '@/integrations/storage/upload';
import type { MediaKind, UploadComplete, UploadedPart, UploadPlan } from '@/models';
import type { ProjectId, ProjectItemId, UploadId } from '@/types/id';

import { duplicateChoiceOf, rememberDuplicateChoice } from './duplicates-choice';
import { limiter, runParts } from './pool';

/** Воспоминаний, которые отправляются одновременно: внутри каждого файлы идут по одному. */
const MAX_FILES = 6;
/** Частей в полёте на всю очередь: столько восьмимегабайтных кусков держим в памяти. */
const MAX_TRANSFERS = 6;
/** Частей одного файла одновременно: на медленной сети меньше потоков — быстрее каждая. */
const PARTS_PER_FILE = 3;
/** Пауза перед повтором временной ошибки: растёт до этого предела. */
const RETRY_MAX_MS = 30_000;

const transfer = limiter(MAX_TRANSFERS);

/** Отменённые во время отправки: работник доиграет текущий шаг и свернётся. */
const cancelled = new Set<string>();

type UploadSession = { done: number; total: number };
const sessions = new Map<ProjectId, UploadSession>();

export type UploadStorageBlock = {
  projectId: ProjectId | null;
  needed: number;
  free: number;
  missing: number;
};

const storageBlocks = new Map<string, UploadStorageBlock>();
const blockListeners = new Set<() => void>();

const blockKey = (projectId: ProjectId | null): string => projectId ?? 'user';

export function uploadStorageBlockOf(projectId: ProjectId | null): UploadStorageBlock | null {
  return storageBlocks.get(blockKey(projectId)) ?? null;
}

export function subscribeUploadStorageBlocks(listener: () => void): () => void {
  blockListeners.add(listener);
  return () => {
    blockListeners.delete(listener);
  };
}

function notifyBlocks(): void {
  for (const listener of blockListeners) listener();
}

function setStorageBlock(block: UploadStorageBlock): void {
  const key = blockKey(block.projectId);
  const existing = storageBlocks.get(key);
  if (existing) {
    storageBlocks.set(key, { ...existing, ...block });
    return;
  }
  storageBlocks.set(key, block);
  notifyBlocks();
}

/** Снимает остановку отгрузки на сервер и продолжает отправку. */
export function retryStorageBlocked(projectId?: ProjectId | null): void {
  if (projectId === undefined) storageBlocks.clear();
  else storageBlocks.delete(blockKey(projectId));
  notifyBlocks();
  void pump();
}

function noteStorageFailure(item: QueuedUpload, error: unknown): boolean {
  if (!isApiError(error) || error.status !== 409 || error.code !== 'capacity_exceeded')
    return false;
  const details = error.details as { reason?: unknown; needed?: unknown; free?: unknown } | null;
  if (details?.reason !== 'storage') return false;
  const needed = typeof details.needed === 'number' ? details.needed : 0;
  const free = typeof details.free === 'number' ? details.free : 0;
  setStorageBlock({
    projectId: item.projectId,
    needed,
    free,
    missing: Math.max(1, needed - free),
  });
  return true;
}

class StoragePausedError extends Error {
  constructor() {
    super('upload is paused until storage is added');
    this.name = 'StoragePausedError';
  }
}

export type UploadErrorCode =
  | 'read'
  | 'format'
  | 'too_large'
  | 'too_many_files'
  | 'storage'
  | 'not_found'
  | 'forbidden'
  | 'network'
  | 'failed';

export class UploadError extends Error {
  constructor(
    readonly code: UploadErrorCode,
    readonly transient: boolean,
  ) {
    super(code);
    this.name = 'UploadError';
  }
}

function classifyFailure(error: unknown): { code: UploadErrorCode; transient: boolean } {
  if (error instanceof UploadError) return { code: error.code, transient: error.transient };
  if (error instanceof StorageError) {
    if (error.status !== null && error.status >= 400 && error.status < 500) {
      return { code: 'failed', transient: error.status === 408 || error.status === 429 };
    }
    return { code: 'network', transient: true };
  }
  if (isApiError(error)) {
    if (error.status === 413) return { code: 'too_large', transient: false };
    if (error.status === 400) return { code: 'format', transient: false };
    if (error.status === 403 || error.status === 401)
      return { code: 'forbidden', transient: false };
    if (error.status === 404) return { code: 'not_found', transient: false };
    if (error.status === 409) return { code: 'too_many_files', transient: false };
    if (error.status === 408 || error.status === 429 || error.status >= 500) {
      return { code: 'network', transient: true };
    }
    return { code: 'failed', transient: false };
  }
  return { code: 'network', transient: true };
}

async function readBytes(uri: string, range: FilePart): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return await readFilePart(uri, range);
  } catch (error) {
    console.warn(`reading ${uri} failed:`, error);
    throw new UploadError('read', false);
  }
}

/** Загрузка, которую сервер нашёл повтором уже лежащего в воспоминании кадра. */
export type DuplicateSkip = {
  uploadId: UploadId;
  projectId: ProjectId;
  fileName: string;
  kind: MediaKind;
  /** Кадр, который сервер уже успел создать и удалить: по нему лежат локальные предпросмотры. */
  itemId: ProjectItemId | null;
  at: number;
};

/** Файл, который ещё до отправки похож на уже лежащий в воспоминании кадр, остаётся плиткой. */
export const SUSPECTED = 'suspected';

const DUPLICATE_POLL_MS = 3000;
const FINISH_LINGER_MS = 800;
const RECENT_LIMIT = 100;
let recent: DuplicateSkip[] = [];
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let polling = false;

/** Сколько файлов текущей загрузки уже дошло до сервера — для счёта на главной кнопке. */
export function uploadSessionOf(projectId: ProjectId): UploadSession | null {
  return sessions.get(projectId) ?? null;
}

/** Набор объявлен целиком в момент добавления: счёт начинается с числа выбранных файлов. */
export function beginUploadSession(projectId: ProjectId, total: number): void {
  const session = sessions.get(projectId);
  if (session) session.total += total;
  else sessions.set(projectId, { done: 0, total });
  emit({ ...state });
}

/** После разбора набора счёт равен тому, что осталось отправить, плюс уже отправленное. */
export function settleUploadSession(projectId: ProjectId): void {
  const session = sessions.get(projectId);
  if (!session) return;
  const pending = activePending(projectId);
  if (pending === 0) sessions.delete(projectId);
  else session.total = session.done + pending;
  emit({ ...state });
}

function activePending(projectId: ProjectId): number {
  return state.items.filter(
    (item) =>
      item.projectId === projectId && item.status !== 'failed' && item.status !== 'suspected',
  ).length;
}

type UploadFile = {
  projectId: ProjectId | null;
  uri: string;
  /** Адрес системного предпросмотра: плитка не должна читать полный файл. */
  previewUri?: string | null;
  fileName: string;
  kind: MediaKind;
};

export type QueuedUpload = {
  localId: string;
  /** Порядок файла в наборе: чем меньше, тем раньше его части получают воркеры. */
  order: number;
  projectId: ProjectId | null;
  /** Файл в медиатеке: оттуда читаются части при отправке. */
  uri: string;
  posterUri: string | null;
  fileName: string;
  kind: MediaKind;
  sizeBytes: number;
  capturedAt: string | null;
  durationSeconds: number | null;
  fingerprint: string | null;
  /** Кадр, в который превратилась загрузка: пока запись жива, галерея показывает именно его. */
  itemId: ProjectItemId | null;
  uploadId: UploadId | null;
  partBytes: number | null;
  parts: Record<number, string>;
  readyToComplete: boolean;
  /** Поток из фототеки для видео, скачиваемого из iCloud. */
  streamId: string | null;
  assetId: string | null;
  status: 'checking' | 'suspected' | 'waiting' | 'sending' | 'blocked' | 'failed';
  error: string | null;
};

export type UploadsState = {
  items: QueuedUpload[];
  sending: boolean;
  duplicates: DuplicateSkip[];
};

let nextOrder = 0;

let state: UploadsState = { items: [], sending: false, duplicates: [] };
const listeners = new Set<() => void>();
/** Подписка одних плиток: сюда же идёт ход частей и скачивания из облака. */
const stageListeners = new Set<() => void>();
const downloads = new Map<string, number>();
const completed = new Set<
  (upload: UploadComplete, projectId: ProjectId | null, localId: string) => void | Promise<void>
>();
const localPreviews = new Map<string, string>();
const localPlaybacks = new Map<string, string>();
/** Ключ плитки загрузки для её кадра: одна и та же плитка не пересоздаётся после загрузки. */
const localKeys = new Map<string, string>();
const streamFiles = new Set<string>();
const streamWatches = new Map<string, () => void>();
/** Паузы перед повтором временных ошибок по каждому файлу. */
const retries = new Map<string, { attempts: number; at: number }>();

export const localPreviewOf = (itemId: string): string | undefined => localPreviews.get(itemId);
export const localPlaybackOf = (itemId: string): string | undefined => localPlaybacks.get(itemId);
export const localKeyOf = (itemId: string): string | undefined => localKeys.get(itemId);

const previewJobs = new Map<string, Promise<void>>();
/** Сколько превью готовится одновременно: тяжёлое декодирование не должно вешать телефон. */
const MAX_PREVIEWS = 3;
const previews = limiter(MAX_PREVIEWS);

/**
 * Готовит файл превью из медиатеки для плитки загрузки. Попытки для одной плитки идут
 * по очереди: сначала быстрый системный предпросмотр, потом прочитанный файл.
 */
export function prepareUploadPreview(
  localId: string,
  sourceUri: string,
  kind: MediaKind,
): Promise<void> {
  if (!sourceUri || kind === 'audio') return Promise.resolve();
  const previous = previewJobs.get(localId) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => buildUploadPreview(localId, sourceUri, kind));
  previewJobs.set(localId, next);
  const settle = () => {
    if (previewJobs.get(localId) === next) previewJobs.delete(localId);
  };
  void next.then(settle, settle);
  return next;
}

async function buildUploadPreview(
  localId: string,
  sourceUri: string,
  kind: MediaKind,
): Promise<void> {
  const target = uploadPreviewUri(localId);
  const current = state.items.find((candidate) => candidate.localId === localId);
  if (current?.posterUri === target) return;
  const itemOf = () => [...localKeys.entries()].find(([, id]) => id === localId)?.[0];
  if (!current && itemOf() === undefined) return;
  const uri = await previews(current?.order ?? Number.MAX_SAFE_INTEGER, () =>
    saveUploadPreview(localId, sourceUri, kind),
  );
  if (!uri) return;
  const live = state.items.find((candidate) => candidate.localId === localId);
  if (live) {
    update(localId, { posterUri: uri });
    if (live.itemId !== null) localPreviews.set(live.itemId, uri);
    return;
  }
  const finished = itemOf();
  if (finished) localPreviews.set(finished, uri);
  else removeUploadPreview(localId);
}

export const uploadsState = (): UploadsState => state;

export const subscribeUploads = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const subscribeUploadStage = (listener: () => void): (() => void) => {
  stageListeners.add(listener);
  return () => {
    stageListeners.delete(listener);
  };
};

export const uploadDownloadProgress = (localId: string): number => downloads.get(localId) ?? 0;

export function onUploaded(
  listener: (
    upload: UploadComplete,
    projectId: ProjectId | null,
    localId: string,
  ) => void | Promise<void>,
): () => void {
  completed.add(listener);
  return () => {
    completed.delete(listener);
  };
}

function emit(next: UploadsState, progressOnly = false): void {
  state = next;
  if (!progressOnly) for (const listener of listeners) listener();
  for (const listener of stageListeners) listener();
}

function update(localId: string, patch: Partial<QueuedUpload>): void {
  emit({
    ...state,
    items: state.items.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
  });
}

export function clearUploads(): void {
  for (const stop of streamWatches.values()) stop();
  streamWatches.clear();
  previewJobs.clear();
  localPreviews.clear();
  localPlaybacks.clear();
  localKeys.clear();
  clearUploadPreviews();
  for (const uri of streamFiles) dropStreamFile(uri);
  streamFiles.clear();
  downloads.clear();
  sessions.clear();
  storageBlocks.clear();
  notifyBlocks();
  retries.clear();
  cancelRetryTimer();
  recent = [];
  if (pollTimer !== null) clearTimeout(pollTimer);
  pollTimer = null;
  emit({ items: [], sending: false, duplicates: [] });
}

export function enqueueUploads(
  files: (UploadFile & {
    sizeBytes: number;
    capturedAt?: string | null;
    durationSeconds?: number | null;
    fingerprint?: string | null;
  })[],
): QueuedUpload[] {
  const added = files.map((file): QueuedUpload => {
    const localId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return {
      localId,
      order: nextOrder++,
      projectId: file.projectId,
      uri: file.uri,
      posterUri: file.kind === 'photo' ? (file.previewUri ?? file.uri) : null,
      fileName: file.fileName,
      kind: file.kind,
      sizeBytes: file.sizeBytes,
      capturedAt: file.capturedAt ?? null,
      durationSeconds: file.durationSeconds ?? null,
      fingerprint: file.fingerprint ?? null,
      itemId: null,
      uploadId: null,
      partBytes: null,
      parts: {},
      readyToComplete: false,
      streamId: null,
      assetId: null,
      status: 'waiting',
      error: null,
    };
  });
  emit({ ...state, items: [...state.items, ...added] });
  void pump();
  return added;
}

export type ReservedUpload = {
  assetId?: string | null;
  previewUri: string;
  fileName: string;
  kind: MediaKind;
  capturedAt: string | null;
  durationSeconds: number | null;
};

/** Ставит плитку в галерею ещё до того, как о файле прочитаны сведения. */
export function reserveUploads(projectId: ProjectId, files: ReservedUpload[]): QueuedUpload[] {
  const added = files.map(
    (file): QueuedUpload => ({
      localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      order: nextOrder++,
      projectId,
      uri: '',
      posterUri: file.previewUri,
      fileName: file.fileName,
      kind: file.kind,
      sizeBytes: 0,
      capturedAt: file.capturedAt,
      durationSeconds: file.durationSeconds,
      fingerprint: null,
      itemId: null,
      uploadId: null,
      partBytes: null,
      parts: {},
      readyToComplete: false,
      streamId: null,
      assetId: file.assetId ?? null,
      status: 'checking',
      error: null,
    }),
  );
  emit({ ...state, items: [...state.items, ...added] });
  return added;
}

/** Ход скачивания оригинала из iCloud для готовящейся плитки. */
export function noteDownloadProgress(localId: string, progress: number): void {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'checking') return;
  const value = Math.round(Math.min(1, Math.max(0, progress)) * 100) / 100;
  if ((downloads.get(localId) ?? 0) === value) return;
  downloads.set(localId, value);
  for (const listener of stageListeners) listener();
}

export type FilledUpload = {
  uri: string;
  previewUri?: string | null;
  fileName: string;
  kind: MediaKind;
  sizeBytes: number;
  capturedAt: string | null;
  durationSeconds: number | null;
};

/** Отдаёт прочитанный файл зарезервированной плитке; отменённую плитку не трогаем. */
export function fillUpload(localId: string, file: FilledUpload): boolean {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'checking') return false;
  downloads.delete(localId);
  update(localId, {
    uri: file.uri,
    fileName: file.fileName,
    kind: file.kind,
    sizeBytes: file.sizeBytes,
    capturedAt: file.capturedAt,
    durationSeconds: file.durationSeconds,
    status: 'waiting',
  });
  void pump();
  return true;
}

export type StreamedUpload = {
  assetId: string;
  streamId: string;
  uri: string;
  fileName: string;
  kind: MediaKind;
  capturedAt: string | null;
  durationSeconds: number | null;
};

function dropStreamFile(uri: string): void {
  if (!uri) return;
  streamFiles.delete(uri);
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (error) {
    console.warn(`streamed file ${uri} could not be removed:`, error);
  }
}

function stopStreamWatch(localId: string): void {
  streamWatches.get(localId)?.();
  streamWatches.delete(localId);
}

/** Начинает скачивать видео из iCloud в файл; отправка ждёт своей очереди. */
export function startStreamUpload(localId: string, stream: StreamedUpload): boolean {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'checking') return false;
  stopStreamWatch(localId);
  update(localId, {
    uri: stream.uri,
    fileName: stream.fileName,
    kind: stream.kind,
    sizeBytes: 0,
    capturedAt: stream.capturedAt,
    durationSeconds: stream.durationSeconds,
    streamId: stream.streamId,
    assetId: stream.assetId,
    readyToComplete: false,
    uploadId: null,
    partBytes: null,
    parts: {},
  });
  const stopProgress = watchAssetProgress(stream.assetId, (progress) =>
    noteDownloadProgress(localId, progress),
  );
  streamFiles.add(stream.uri);
  let stopState = () => {};
  streamWatches.set(localId, () => {
    stopProgress();
    stopState();
  });
  stopState = watchAssetStream(stream.streamId, (current) => {
    if (!current.done) return;
    stopStreamWatch(localId);
    const upload = state.items.find((candidate) => candidate.localId === localId);
    if (upload?.status !== 'checking') return;
    if (current.error) {
      console.warn(`streaming ${upload.fileName} failed: ${current.error}`);
      if (streamFiles.has(upload.uri)) dropStreamFile(upload.uri);
      update(localId, { streamId: null, sizeBytes: 0 });
      markPrepareFailed(localId, 'read');
      return;
    }
    const file = new File(upload.uri);
    const size = file.exists ? (file.size ?? 0) : 0;
    if (size <= 0) {
      if (streamFiles.has(upload.uri)) dropStreamFile(upload.uri);
      update(localId, { streamId: null, sizeBytes: 0 });
      markPrepareFailed(localId, 'read');
      return;
    }
    downloads.delete(localId);
    update(localId, { sizeBytes: size, status: 'waiting', streamId: null, error: null });
    void prepareUploadPreview(localId, upload.uri, 'video');
    void pump();
  });
  if (!streamWatches.has(localId)) stopState();
  return true;
}

/** При ошибке подготовки файл остаётся плиткой с понятной ошибкой и повтором. */
export function markPrepareFailed(localId: string, error: UploadErrorCode): void {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'checking') return;
  stopStreamWatch(localId);
  downloads.delete(localId);
  update(localId, { status: 'failed', error });
  kick();
}

async function prepareLocal(localId: string, assetId: string): Promise<void> {
  try {
    const local = await resolveDeviceAsset(assetId, (progress) =>
      noteDownloadProgress(localId, progress),
    );
    const current = state.items.find((candidate) => candidate.localId === localId);
    if (current?.status !== 'checking') return;
    downloads.delete(localId);
    update(localId, {
      uri: local.uri,
      posterUri: current.posterUri ?? local.previewUri,
      fileName: local.fileName,
      kind: local.kind,
      sizeBytes: local.sizeBytes,
      capturedAt: local.capturedAt,
      durationSeconds: local.durationSeconds,
      status: 'waiting',
      error: null,
    });
    void prepareUploadPreview(localId, local.uri, local.kind);
    void pump();
  } catch (error) {
    console.warn(`preparing ${localId} failed:`, error);
    markPrepareFailed(localId, 'read');
  }
}

function scheduleDuplicatePoll(delay = DUPLICATE_POLL_MS): void {
  if (pollTimer !== null || recent.length === 0) return;
  pollTimer = setTimeout(() => {
    pollTimer = null;
    void pollDuplicates();
  }, delay);
}

/** Спрашивает у сервера, не признал ли он какую-то из загруженных недавно файлов дублем. */
async function pollDuplicates(): Promise<void> {
  if (polling || recent.length === 0) return;
  const token = currentToken();
  if (!token) return;
  polling = true;
  const snapshot = recent.slice();
  const resolved = new Set<UploadId>();
  const found: DuplicateSkip[] = [];
  try {
    const projectIds = [...new Set(snapshot.map((entry) => entry.projectId))];
    for (const projectId of projectIds) {
      const page = await listUploads(token, projectId, { limit: 100 });
      const byId = new Map(page.items.map((upload) => [upload.id, upload]));
      for (const entry of snapshot) {
        if (entry.projectId !== projectId) continue;
        const upload = byId.get(entry.uploadId);
        if (!upload) {
          resolved.add(entry.uploadId);
          continue;
        }
        if (upload.status === 'duplicate') {
          found.push(entry);
          resolved.add(entry.uploadId);
        } else if (upload.status === 'failed') {
          resolved.add(entry.uploadId);
        } else if (
          upload.derive === 'done' ||
          upload.derive === 'failed' ||
          upload.derive === null
        ) {
          // Штатная обработка закончилась, дублем файл не назвали.
          resolved.add(entry.uploadId);
        }
        // Пока обработка в очереди или идёт, ждём — она ещё может назвать файл дублем.
      }
    }
  } catch {
    // Повторим при следующем заходе.
  } finally {
    polling = false;
  }
  if (resolved.size > 0) {
    recent = recent.filter((entry) => !resolved.has(entry.uploadId));
  }
  if (found.length > 0) {
    const known = new Set(state.duplicates.map((entry) => entry.uploadId));
    const fresh = found.filter((entry) => !known.has(entry.uploadId));
    applyDetectedDuplicates(fresh);
  }
  scheduleDuplicatePoll();
}

/** Запоминает ответ пользователя по дублям проекта и сразу применяет его к текущим. */
export async function answerDuplicates(
  projectId: ProjectId,
  choice: 'keep' | 'skip',
): Promise<void> {
  rememberDuplicateChoice(projectId, choice);
  const pending = state.duplicates.filter((entry) => entry.projectId === projectId);
  const local = state.items.filter(
    (item) => item.projectId === projectId && item.status === 'suspected',
  );
  if (choice === 'keep') {
    for (const entry of pending) {
      const itemId = await acceptDuplicate(entry.uploadId);
      if (itemId) await loadItem(projectId, itemId).catch(() => undefined);
    }
    for (const item of local) sendSuspected(item.localId);
    return;
  }
  for (const entry of pending) forgetDuplicate(entry);
  for (const item of local) removeUpload(item.localId);
}

function applyDetectedDuplicates(entries: DuplicateSkip[]): void {
  if (entries.length === 0) return;
  const shown: DuplicateSkip[] = [];
  for (const entry of entries) {
    const choice = duplicateChoiceOf(entry.projectId);
    if (choice === 'skip') {
      forgetDuplicate(entry);
    } else if (choice === 'keep') {
      void keepAutomatically(entry);
    } else {
      shown.push(entry);
    }
  }
  if (shown.length > 0) emit({ ...state, duplicates: [...state.duplicates, ...shown] });
}

function forgetDuplicate(entry: DuplicateSkip): void {
  if (entry.itemId !== null) {
    const localId = localKeys.get(entry.itemId);
    forgetItem(entry.projectId, entry.itemId);
    localPreviews.delete(entry.itemId);
    localPlaybacks.delete(entry.itemId);
    localKeys.delete(entry.itemId);
    if (localId) removeUploadPreview(localId);
  }
  if (state.duplicates.some((candidate) => candidate.uploadId === entry.uploadId)) {
    emit({
      ...state,
      duplicates: state.duplicates.filter((candidate) => candidate.uploadId !== entry.uploadId),
    });
  }
}

async function keepDuplicateEntry(entry: DuplicateSkip): Promise<ProjectItemId | null> {
  const token = currentToken();
  if (!token) return null;
  try {
    const itemId = await keepUploadDuplicate(token, entry.projectId, entry.uploadId);
    if (entry.itemId !== null && itemId !== entry.itemId) {
      const preview = localPreviews.get(entry.itemId);
      if (preview) localPreviews.set(itemId, preview);
      const playback = localPlaybacks.get(entry.itemId);
      if (playback) localPlaybacks.set(itemId, playback);
      const key = localKeys.get(entry.itemId);
      if (key) localKeys.set(itemId, key);
      localPreviews.delete(entry.itemId);
      localPlaybacks.delete(entry.itemId);
      localKeys.delete(entry.itemId);
    }
    return itemId;
  } catch {
    return null;
  }
}

async function keepAutomatically(entry: DuplicateSkip): Promise<void> {
  const itemId = await keepDuplicateEntry(entry);
  if (itemId === null) {
    // Сервер не принял файл — вернём вопрос, чтобы человек мог повторить позже.
    emit({ ...state, duplicates: [...state.duplicates, entry] });
    return;
  }
  await loadItem(entry.projectId, itemId).catch(() => undefined);
}

/** Оставляет найденный дубль в воспоминании: файл уже на сервере, отправлять заново не нужно. */
export async function acceptDuplicate(uploadId: UploadId): Promise<ProjectItemId | null> {
  const skip = state.duplicates.find((entry) => entry.uploadId === uploadId);
  if (!skip) return null;
  const itemId = await keepDuplicateEntry(skip);
  if (itemId === null) return null;
  emit({
    ...state,
    duplicates: state.duplicates.filter((entry) => entry.uploadId !== uploadId),
  });
  return itemId;
}

/** Оставляет плитку сведения о файле, но не отправляет его: похоже на уже лежащий кадр. */
export function markSuspected(localId: string, file: FilledUpload): boolean {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'checking') return false;
  const choice = duplicateChoiceOf(item.projectId);
  if (choice === 'skip') {
    removeUpload(localId);
    return true;
  }
  downloads.delete(localId);
  if (choice === 'keep') {
    update(localId, { ...file, status: 'waiting' });
    void pump();
    return true;
  }
  update(localId, { ...file, status: 'suspected' });
  kick();
  return true;
}

/** Отправляет отложенный файл: окончательно решает сервер. */
export function sendSuspected(localId: string): void {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'suspected') return;
  update(localId, { status: 'waiting' });
  void pump();
}

export function dismissSuspected(localId: string): void {
  removeUpload(localId);
}

export function dismissDuplicate(uploadId: UploadId): void {
  emit({
    ...state,
    duplicates: state.duplicates.filter((entry) => entry.uploadId !== uploadId),
  });
}

export function retryUpload(localId: string): void {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (!item) return;
  retries.delete(localId);
  const token = currentToken();
  if (!token) return;
  if (item.assetId !== null && (item.error === 'read' || item.uri === '')) {
    stopStreamWatch(localId);
    if (item.streamId) cancelAssetStream(item.streamId);
    if (streamFiles.has(item.uri)) dropStreamFile(item.uri);
    downloads.delete(localId);
    const fresh = item.uploadId === null;
    update(localId, {
      status: 'checking',
      error: null,
      uri: '',
      streamId: null,
      sizeBytes: fresh ? 0 : item.sizeBytes,
      ...(fresh ? { uploadId: null, partBytes: null, parts: {}, readyToComplete: false } : {}),
    });
    void prepareLocal(localId, item.assetId);
    return;
  }
  // Отправка не удалась: продолжаем ту же загрузку с уже залитых частей.
  update(localId, { status: 'waiting', error: null });
  void pump();
}

export function removeUpload(localId: string): void {
  removeUploads([localId]);
}

/** Убирает пачку плиток одним изменением состояния: для сотен отменённых разом. */
export function removeUploads(localIds: Iterable<string>): void {
  const ids = new Set(localIds);
  if (ids.size === 0) return;
  const targets = state.items.filter((candidate) => ids.has(candidate.localId));
  if (targets.length === 0) return;
  const removed = new Map<ProjectId, number>();
  for (const item of targets) {
    stopStreamWatch(item.localId);
    downloads.delete(item.localId);
    retries.delete(item.localId);
    if (item.status === 'sending' || item.streamId !== null) cancelled.add(item.localId);
    if (item.streamId) cancelAssetStream(item.streamId);
    if (streamFiles.has(item.uri)) dropStreamFile(item.uri);
    previewJobs.delete(item.localId);
    removeUploadPreview(item.localId);
    if (item.itemId) {
      localPreviews.delete(item.itemId);
      localPlaybacks.delete(item.itemId);
      localKeys.delete(item.itemId);
    }
    if (item.projectId !== null) {
      removed.set(item.projectId, (removed.get(item.projectId) ?? 0) + 1);
    }
  }
  const remaining = state.items.filter((candidate) => !ids.has(candidate.localId));
  for (const [projectId, count] of removed) {
    const session = sessions.get(projectId);
    if (session) session.total = Math.max(session.done, session.total - count);
    if (!remaining.some((candidate) => candidate.projectId === projectId)) {
      sessions.delete(projectId);
    }
  }
  const activeKeys = new Set(remaining.map((item) => blockKey(item.projectId)));
  const touchedKeys = new Set(targets.map((item) => blockKey(item.projectId)));
  let blocksChanged = false;
  for (const key of storageBlocks.keys()) {
    const hasBlocked = remaining.some(
      (item) => blockKey(item.projectId) === key && item.status === 'blocked',
    );
    if (activeKeys.has(key) && !(touchedKeys.has(key) && !hasBlocked)) continue;
    storageBlocks.delete(key);
    blocksChanged = true;
  }
  if (blocksChanged) notifyBlocks();
  emit({ ...state, items: remaining });
  const token = currentToken();
  if (token) {
    for (const item of targets) {
      if (item.uploadId) {
        void cancelUpload(token, item.projectId, item.uploadId, true).catch(() => undefined);
      }
    }
  }
  kick();
}

export async function removeProjectUploads(projectId: ProjectId): Promise<void> {
  const token = currentToken();
  const targets = state.items.filter((item) => item.projectId === projectId);
  for (const item of targets) {
    stopStreamWatch(item.localId);
    downloads.delete(item.localId);
    retries.delete(item.localId);
    if (item.status === 'sending' || item.streamId !== null) cancelled.add(item.localId);
    if (item.streamId) cancelAssetStream(item.streamId);
    if (streamFiles.has(item.uri)) dropStreamFile(item.uri);
    previewJobs.delete(item.localId);
    removeUploadPreview(item.localId);
    if (item.itemId) {
      localPreviews.delete(item.itemId);
      localPlaybacks.delete(item.itemId);
      localKeys.delete(item.itemId);
    }
  }
  sessions.delete(projectId);
  if (storageBlocks.delete(blockKey(projectId))) notifyBlocks();
  recent = recent.filter((entry) => entry.projectId !== projectId);
  emit({
    ...state,
    items: state.items.filter((item) => item.projectId !== projectId),
    duplicates: state.duplicates.filter((entry) => entry.projectId !== projectId),
  });
  await Promise.all(
    targets.map((item) =>
      token && item.uploadId
        ? cancelUpload(token, item.projectId, item.uploadId, true).catch(() => undefined)
        : Promise.resolve(),
    ),
  );
  kick();
}

const active = new Map<string, string>();
let activeCount = 0;
let pumping = false;
let pumpWaiters: (() => void)[] = [];
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimerAt = 0;

function captureTime(item: QueuedUpload): number {
  if (item.capturedAt === null) return Number.NaN;
  return Date.parse(item.capturedAt);
}

/** Очередь воспоминания: от старых кадров к новым, без даты — в порядке добавления. */
function compareQueue(left: QueuedUpload, right: QueuedUpload): number {
  const a = captureTime(left);
  const b = captureTime(right);
  const aMissing = Number.isNaN(a);
  const bMissing = Number.isNaN(b);
  if (aMissing !== bMissing) return aMissing ? 1 : -1;
  if (!aMissing && a !== b) return a - b;
  return left.order - right.order;
}

function isPendingSend(item: QueuedUpload): boolean {
  return item.itemId === null && item.status !== 'failed' && item.status !== 'suspected';
}

function cancelRetryTimer(): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  retryTimerAt = 0;
}

function wakeAt(at: number): void {
  if (retryTimer !== null && retryTimerAt <= at) return;
  cancelRetryTimer();
  retryTimerAt = at;
  retryTimer = setTimeout(
    () => {
      retryTimer = null;
      retryTimerAt = 0;
      void pump();
    },
    Math.max(0, at - Date.now()),
  );
}

/** Следующий файл воспоминания: более ранний ещё готовится — не обгоняем его. */
function nextFor(key: string): QueuedUpload | undefined {
  if (storageBlocks.has(key)) return undefined;
  const items = state.items
    .filter((item) => blockKey(item.projectId) === key && isPendingSend(item))
    .sort(compareQueue);
  const first = items[0];
  if (!first) return undefined;
  // Загрузка невозможна, пока файл не подготовлен; ждём его готовности.
  if (first.status === 'checking') return undefined;
  const retry = retries.get(first.localId);
  if (retry && retry.at > Date.now()) {
    wakeAt(retry.at);
    return undefined;
  }
  return first;
}

function hasStartable(): boolean {
  const keys = new Set(state.items.filter(isPendingSend).map((item) => blockKey(item.projectId)));
  for (const key of keys) {
    if (active.has(key)) continue;
    if (nextFor(key)) return true;
  }
  return false;
}

/** Будит отправку после смены состояния плитки, если очередь уже стоит. */
function kick(): void {
  if (pumping) startMoreUploads();
  else if (hasStartable()) void pump();
}

function finishPump(): void {
  if (activeCount > 0) return;
  if (hasStartable()) {
    startMoreUploads();
    return;
  }
  pumping = false;
  emit({ ...state, sending: false });
  const waiters = pumpWaiters;
  pumpWaiters = [];
  for (const resolve of waiters) resolve();
}

function handleFailure(localId: string, error: unknown): void {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (!item) return;
  if (noteStorageFailure(item, error)) {
    update(localId, { status: 'blocked', error: 'storage' });
    return;
  }
  const { code, transient } = classifyFailure(error);
  if (transient) {
    const attempts = (retries.get(localId)?.attempts ?? 0) + 1;
    const delay = Math.min(RETRY_MAX_MS, 1000 * 2 ** (attempts - 1));
    const at = Date.now() + delay;
    retries.set(localId, { attempts, at });
    update(localId, { status: 'waiting', error: null });
    wakeAt(at);
    console.warn(`upload ${localId} failed, retrying in ${delay}ms:`, error);
    return;
  }
  retries.delete(localId);
  update(localId, { status: 'failed', error: code });
  console.warn(`upload ${localId} failed:`, error);
}

function startMoreUploads(): void {
  if (!pumping) return;
  const token = currentToken();
  if (!token) {
    finishPump();
    return;
  }
  let started = false;
  const keys = [...new Set(state.items.map((item) => blockKey(item.projectId)))];
  for (const key of keys) {
    if (activeCount >= MAX_FILES) break;
    if (active.has(key)) continue;
    const item = nextFor(key);
    if (!item) continue;
    const localId = item.localId;
    active.set(key, localId);
    activeCount += 1;
    started = true;
    void (async () => {
      try {
        const sent = await send(item, token);
        if (sent) await finish(sent.item, sent.done);
      } catch (error) {
        handleFailure(localId, error);
      } finally {
        if (active.get(key) === localId) active.delete(key);
        activeCount = Math.max(0, activeCount - 1);
        cancelled.delete(localId);
        if (pumping) startMoreUploads();
        else finishPump();
      }
    })();
  }
  if (!started && activeCount === 0) finishPump();
}

export function pump(): Promise<void> {
  if (pumping) {
    startMoreUploads();
    return new Promise((resolve) => {
      pumpWaiters.push(resolve);
    });
  }
  const token = currentToken();
  if (!token) return Promise.resolve();
  pumping = true;
  emit({ ...state, sending: true });
  const waiter = new Promise<void>((resolve) => {
    pumpWaiters.push(resolve);
  });
  startMoreUploads();
  return waiter;
}

function rangeOf(sizeBytes: number, partBytes: number, number: number): FilePart {
  const start = (number - 1) * partBytes;
  return { start, length: Math.min(partBytes, sizeBytes - start) };
}

async function planFor(item: QueuedUpload, token: string): Promise<UploadPlan> {
  if (item.uploadId === null) {
    const plan = await startUpload(token, item.projectId, {
      kind: item.kind,
      sizeBytes: item.sizeBytes,
      fileName: item.fileName.slice(0, 255),
      capturedAt: item.capturedAt,
      durationSeconds: item.durationSeconds,
    });
    update(item.localId, {
      uploadId: plan.id,
      partBytes: plan.partBytes,
      parts: {},
      status: 'sending',
    });
    return plan;
  }
  let plan: UploadPlan;
  try {
    plan = await resumeUpload(token, item.projectId, item.uploadId);
  } catch (error) {
    if (!isApiError(error) || error.status !== 404) throw error;
    // Сервер уже закрыл загрузку (зависла или протухла): начнём файл заново после паузы.
    update(item.localId, { uploadId: null, partBytes: null, parts: {}, readyToComplete: false });
    throw new UploadError('network', true);
  }
  const patch: Partial<QueuedUpload> =
    plan.partBytes === item.partBytes
      ? { status: 'sending' }
      : { status: 'sending', partBytes: plan.partBytes, parts: {} };
  update(item.localId, patch);
  return plan;
}

/** Части одного файла записываются из нескольких работников — сводим их к последнему состоянию. */
function addPart(localId: string, number: number, etag: string): void {
  retries.delete(localId);
  emit(
    {
      ...state,
      items: state.items.map((item) =>
        item.localId === localId
          ? { ...item, parts: { ...item.parts, [number]: etag }, error: null }
          : item,
      ),
    },
    true,
  );
}

type Sent = { item: QueuedUpload; done: UploadComplete };

async function send(item: QueuedUpload, token: string): Promise<Sent | null> {
  if (storageBlocks.has(blockKey(item.projectId))) return null;
  // Статус меняем до первого ожидания: отмена должна видеть, что файл уже взят в работу.
  update(item.localId, { status: 'sending' });
  if (cancelled.has(item.localId)) return null;
  const file = item;
  if (!state.items.some((candidate) => candidate.localId === file.localId)) return null;
  if (file.sizeBytes <= 0) throw new UploadError('read', false);
  const finishUpload = async (current: QueuedUpload, uploadId: UploadId): Promise<Sent | null> => {
    const parts: UploadedPart[] = Object.entries(current.parts).map(([number, etag]) => ({
      part_number: Number(number),
      etag,
    }));
    try {
      return {
        item: current,
        done: await completeUpload(token, current.projectId, uploadId, parts),
      };
    } catch (error) {
      if (noteStorageFailure(current, error)) {
        update(current.localId, { status: 'blocked', error: 'storage', readyToComplete: true });
        return null;
      }
      if (isApiError(error) && error.status === 404) {
        // Загрузки на сервере уже нет — соберём файл заново.
        update(current.localId, {
          uploadId: null,
          partBytes: null,
          parts: {},
          readyToComplete: false,
        });
        throw new UploadError('network', true);
      }
      throw error;
    }
  };
  if (file.readyToComplete && file.uploadId !== null) {
    const current = state.items.find((candidate) => candidate.localId === file.localId);
    if (!current?.uploadId) return null;
    return finishUpload(current, current.uploadId);
  }
  let plan: UploadPlan = await planFor(file, token);
  if (cancelled.has(file.localId)) {
    void cancelUpload(token, file.projectId, plan.id, true).catch(() => undefined);
    return null;
  }
  const partBytes = plan.partBytes;
  const total = Math.ceil(file.sizeBytes / partBytes);

  const sendPart = async (number: number): Promise<void> => {
    if (cancelled.has(file.localId)) return;
    if (storageBlocks.has(blockKey(file.projectId))) throw new StoragePausedError();
    const known = state.items.find((candidate) => candidate.localId === file.localId);
    if (!known || known.parts[number] !== undefined) return;
    const range = rangeOf(file.sizeBytes, partBytes, number);
    const bytes = await readBytes(file.uri, range);
    const perform = () =>
      transfer(file.order, async () => {
        if (storageBlocks.has(blockKey(file.projectId))) throw new StoragePausedError();
        const url = plan.parts[number - 1];
        if (!url) throw new Error(`no link for part ${number}`);
        return putPart(url, bytes);
      });
    let etag: string;
    try {
      etag = await perform();
    } catch (error) {
      if (error instanceof StoragePausedError) throw error;
      if (error instanceof UploadError) throw error;
      // Ссылки живут час: переписываем их у той же загрузки, а не начинаем новую.
      const latest = state.items.find((candidate) => candidate.localId === file.localId);
      if (!latest) throw new Error('upload was removed');
      const next = await planFor(latest, token);
      if (next.partBytes !== partBytes) throw new UploadError('failed', false);
      plan = next;
      etag = await perform();
    }
    addPart(file.localId, number, etag);
  };

  const failure = await runParts(total, PARTS_PER_FILE, sendPart);
  if (failure instanceof StoragePausedError) {
    const latest = state.items.find((candidate) => candidate.localId === file.localId);
    if (latest) update(latest.localId, { status: 'blocked', error: 'storage' });
    return null;
  }
  if (failure !== null) {
    if (failure instanceof StorageError && failure.status === 404) {
      update(file.localId, { uploadId: null, partBytes: null, parts: {}, readyToComplete: false });
      throw new UploadError('network', true);
    }
    throw failure;
  }
  if (cancelled.has(file.localId)) {
    void cancelUpload(token, file.projectId, plan.id, true).catch(() => undefined);
    return null;
  }

  const current = state.items.find((candidate) => candidate.localId === file.localId);
  if (!current) return null;
  update(file.localId, { readyToComplete: true });
  if (storageBlocks.has(blockKey(file.projectId))) {
    update(file.localId, { status: 'blocked', error: 'storage' });
    return null;
  }
  return finishUpload(current, plan.id);
}

async function finish(item: QueuedUpload, done: UploadComplete): Promise<void> {
  if (item.projectId !== null) {
    const session = sessions.get(item.projectId);
    if (session) session.done += 1;
  }
  downloads.delete(item.localId);
  retries.delete(item.localId);
  update(item.localId, { itemId: done.itemId, error: null });
  if (done.itemId !== null) {
    const latest = state.items.find((candidate) => candidate.localId === item.localId) ?? item;
    if (latest.posterUri) localPreviews.set(done.itemId, latest.posterUri);
    if (latest.kind === 'video') {
      localPlaybacks.set(done.itemId, latest.uri);
    }
    localKeys.set(done.itemId, item.localId);
  }
  // Сервер ещё считает отпечаток: спросим чуть позже, не признал ли он файл дублем.
  if (item.projectId !== null && item.uploadId !== null) {
    recent.push({
      uploadId: item.uploadId,
      projectId: item.projectId,
      fileName: item.fileName,
      kind: item.kind,
      itemId: done.itemId,
      at: Date.now(),
    });
    if (recent.length > RECENT_LIMIT) recent = recent.slice(-RECENT_LIMIT);
    scheduleDuplicatePoll();
  }
  await Promise.allSettled(
    [...completed].map((listener) => listener(done, item.projectId, item.localId)),
  );
  // Кольцо прогресса должно дойти до конца и постоять полсекунды, прежде чем плитка
  // загрузки уступит место кадру.
  setTimeout(() => {
    const remaining = state.items.filter((candidate) => candidate.localId !== item.localId);
    if (remaining.length === state.items.length) return;
    if (
      item.projectId !== null &&
      !remaining.some(
        (candidate) =>
          candidate.projectId === item.projectId &&
          candidate.status !== 'failed' &&
          candidate.status !== 'suspected',
      )
    ) {
      sessions.delete(item.projectId);
    }
    emit({ ...state, items: remaining });
  }, FINISH_LINGER_MS);
}

onSignOut(clearUploads);
onCacheCleared(clearUploads);
onProjectDeleted((projectId) => {
  void removeProjectUploads(projectId);
});
