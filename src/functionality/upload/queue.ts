import { currentToken, onSignOut } from '@/functionality/auth/session';
import { onProjectDeleted } from '@/functionality/project/projects';
import {
  cancelUpload,
  completeUpload,
  keepDuplicate as keepUploadDuplicate,
  listUploads,
  resumeUpload,
  startUpload,
} from '@/integrations/api';
import { onCacheCleared } from '@/integrations/files/media-cache';
import { type FilePart, readFilePart } from '@/integrations/files/parts';
import { putPart } from '@/integrations/storage/upload';
import type { MediaKind, UploadComplete, UploadedPart, UploadPlan } from '@/models';
import type { ProjectId, ProjectItemId, UploadId } from '@/types/id';

import { limiter, runParts, runPool } from './pool';

/** Файлов, которые готовятся и отправляются одновременно. */
const MAX_FILES = 6;
/** Частей в полёте на всю очередь: столько восьмимегабайтных кусков держим в памяти. */
const MAX_TRANSFERS = 6;
/** Частей одного файла одновременно. */
const PARTS_PER_FILE = 3;

const transfer = limiter(MAX_TRANSFERS);

/** Отменённые во время отправки: работник доиграет текущий шаг и свернётся. */
const cancelled = new Set<string>();

type UploadSession = { done: number; total: number };
const sessions = new Map<ProjectId, UploadSession>();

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
  const pending = state.items.filter((item) => item.projectId === projectId).length;
  if (pending === 0) sessions.delete(projectId);
  else session.total = session.done + pending;
  emit({ ...state });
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
  status: 'checking' | 'suspected' | 'waiting' | 'sending' | 'failed';
  error: string | null;
};

export type UploadsState = {
  items: QueuedUpload[];
  sending: boolean;
  duplicates: DuplicateSkip[];
};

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

export const localPreviewOf = (itemId: string): string | undefined => localPreviews.get(itemId);
export const localPlaybackOf = (itemId: string): string | undefined => localPlaybacks.get(itemId);
export const localKeyOf = (itemId: string): string | undefined => localKeys.get(itemId);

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
  localPreviews.clear();
  localPlaybacks.clear();
  localKeys.clear();
  downloads.clear();
  sessions.clear();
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
      status: 'waiting',
      error: null,
    };
  });
  emit({ ...state, items: [...state.items, ...added] });
  void pump();
  return added;
}

export type ReservedUpload = {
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
    if (fresh.length > 0) emit({ ...state, duplicates: [...state.duplicates, ...fresh] });
  }
  scheduleDuplicatePoll();
}

/** Оставляет найденный дубль в воспоминании: файл уже на сервере, отправлять заново не нужно. */
export async function acceptDuplicate(uploadId: UploadId): Promise<ProjectItemId | null> {
  const skip = state.duplicates.find((entry) => entry.uploadId === uploadId);
  const token = currentToken();
  if (!skip || !token) return null;
  try {
    const itemId = await keepUploadDuplicate(token, skip.projectId, uploadId);
    if (skip.itemId && itemId !== skip.itemId) {
      const preview = localPreviews.get(skip.itemId);
      if (preview) localPreviews.set(itemId, preview);
      const playback = localPlaybacks.get(skip.itemId);
      if (playback) localPlaybacks.set(itemId, playback);
      const key = localKeys.get(skip.itemId);
      if (key) localKeys.set(itemId, key);
      localPreviews.delete(skip.itemId);
      localPlaybacks.delete(skip.itemId);
      localKeys.delete(skip.itemId);
    }
    emit({
      ...state,
      duplicates: state.duplicates.filter((entry) => entry.uploadId !== uploadId),
    });
    return itemId;
  } catch {
    return null;
  }
}

/** Оставляет плитку сведения о файле, но не отправляет его: похоже на уже лежащий кадр. */
export function markSuspected(localId: string, file: FilledUpload): boolean {
  const item = state.items.find((candidate) => candidate.localId === localId);
  if (item?.status !== 'checking') return false;
  downloads.delete(localId);
  update(localId, { ...file, status: 'suspected' });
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
  const token = currentToken();
  if (token && item?.uploadId) {
    void cancelUpload(token, item.projectId, item.uploadId, true).catch(() => undefined);
  }
  downloads.delete(localId);
  update(localId, {
    status: 'waiting',
    error: null,
    uploadId: null,
    partBytes: null,
    parts: {},
  });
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
    downloads.delete(item.localId);
    if (item.status === 'sending') cancelled.add(item.localId);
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
  emit({ ...state, items: remaining });
  const token = currentToken();
  if (token) {
    for (const item of targets) {
      if (item.uploadId) {
        void cancelUpload(token, item.projectId, item.uploadId, true).catch(() => undefined);
      }
    }
  }
}

export async function removeProjectUploads(projectId: ProjectId): Promise<void> {
  const token = currentToken();
  const targets = state.items.filter((item) => item.projectId === projectId);
  for (const item of targets) {
    downloads.delete(item.localId);
    if (item.status === 'sending') cancelled.add(item.localId);
    if (item.itemId) {
      localPreviews.delete(item.itemId);
      localPlaybacks.delete(item.itemId);
      localKeys.delete(item.itemId);
    }
  }
  sessions.delete(projectId);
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
}

export async function pump(): Promise<void> {
  if (state.sending) return;
  const token = currentToken();
  if (!token) return;
  emit({ ...state, sending: true });
  const inFlight = new Set<string>();
  try {
    await runPool(
      () => state.items.find((item) => item.status === 'waiting' && !inFlight.has(item.localId)),
      async (item) => {
        inFlight.add(item.localId);
        try {
          const sent = await send(item, token);
          if (sent) await finish(sent.item, sent.done);
        } catch (error) {
          update(item.localId, {
            status: 'failed',
            error: error instanceof Error ? error.message : 'upload failed',
          });
        } finally {
          inFlight.delete(item.localId);
          cancelled.delete(item.localId);
        }
      },
      MAX_FILES,
    );
  } finally {
    emit({ ...state, sending: false });
    // Пока пул дорабатывал последние файлы, могли поставить новые.
    if (state.items.some((item) => item.status === 'waiting')) void pump();
  }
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
  const plan = await resumeUpload(token, item.projectId, item.uploadId);
  const patch: Partial<QueuedUpload> =
    plan.partBytes === item.partBytes
      ? { status: 'sending' }
      : { status: 'sending', partBytes: plan.partBytes, parts: {} };
  update(item.localId, patch);
  return plan;
}

/** Части одного файла записываются из нескольких работников — сводим их к последнему состоянию. */
function addPart(localId: string, number: number, etag: string): void {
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
  // Статус меняем до первого ожидания: отмена должна видеть, что файл уже взят в работу.
  update(item.localId, { status: 'sending' });
  if (cancelled.has(item.localId)) return null;
  const file = item;
  if (!state.items.some((candidate) => candidate.localId === file.localId)) return null;
  let plan: UploadPlan = await planFor(file, token);
  if (cancelled.has(file.localId)) {
    void cancelUpload(token, file.projectId, plan.id, true).catch(() => undefined);
    return null;
  }
  const partBytes = plan.partBytes;
  const total = Math.ceil(file.sizeBytes / partBytes);

  const sendPart = async (number: number): Promise<void> => {
    if (cancelled.has(file.localId)) return;
    const known = state.items.find((candidate) => candidate.localId === file.localId);
    if (!known || known.parts[number] !== undefined) return;
    const range = rangeOf(file.sizeBytes, partBytes, number);
    const perform = () =>
      transfer(async () => {
        const url = plan.parts[number - 1];
        if (!url) throw new Error(`no link for part ${number}`);
        return putPart(url, await readFilePart(file.uri, range));
      });
    let etag: string;
    try {
      etag = await perform();
    } catch {
      // Ссылки живут час: переписываем их у той же загрузки, а не начинаем новую.
      const latest = state.items.find((candidate) => candidate.localId === file.localId);
      if (!latest) throw new Error('upload was removed');
      const next = await planFor(latest, token);
      if (next.partBytes !== partBytes) throw new Error('part size changed');
      plan = next;
      etag = await perform();
    }
    addPart(file.localId, number, etag);
  };

  const failure = await runParts(total, PARTS_PER_FILE, sendPart);
  if (failure !== null) throw failure;
  if (cancelled.has(file.localId)) {
    void cancelUpload(token, file.projectId, plan.id, true).catch(() => undefined);
    return null;
  }

  const current = state.items.find((candidate) => candidate.localId === file.localId);
  if (!current) return null;
  const parts: UploadedPart[] = Object.entries(current.parts).map(([number, etag]) => ({
    part_number: Number(number),
    etag,
  }));
  return { item: file, done: await completeUpload(token, file.projectId, plan.id, parts) };
}

async function finish(item: QueuedUpload, done: UploadComplete): Promise<void> {
  if (item.projectId !== null) {
    const session = sessions.get(item.projectId);
    if (session) session.done += 1;
  }
  downloads.delete(item.localId);
  update(item.localId, { itemId: done.itemId });
  if (done.itemId !== null) {
    if (item.posterUri) localPreviews.set(done.itemId, item.posterUri);
    if (item.kind === 'video') {
      localPlaybacks.set(done.itemId, item.uri);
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
      !remaining.some((candidate) => candidate.projectId === item.projectId)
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
