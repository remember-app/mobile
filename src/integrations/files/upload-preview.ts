import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as VideoThumbnails from 'expo-video-thumbnails';

import type { MediaKind } from '@/models';

const SIDE = 480;
const QUALITY = 0.75;

const folder = () => new Directory(Paths.document, 'upload-previews');
const safeId = (localId: string) => localId.replace(/[^a-z0-9_-]/gi, '_');

export function uploadPreviewUri(localId: string): string {
  return new File(folder(), `${safeId(localId)}.jpg`).uri;
}

async function imageFrame(sourceUri: string): Promise<string> {
  const context = ImageManipulator.manipulate(sourceUri, { maxWidth: SIDE, maxHeight: SIDE });
  try {
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY });
      return saved.uri;
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

async function videoFrame(sourceUri: string): Promise<string> {
  const frame = await VideoThumbnails.getThumbnailAsync(sourceUri, { time: 0, quality: QUALITY });
  return frame.uri;
}

/** Файл медиатеки система может не отдать напрямую: копируем в свой кэш и снимаем кадр оттуда. */
async function copiedVideoFrame(sourceUri: string): Promise<string> {
  const path = sourceUri.split(/[?#]/)[0] ?? '';
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const suffix = /^[a-z0-9]{1,5}$/.test(extension) && path.includes('.') ? `.${extension}` : '.mp4';
  const temp = new File(
    Paths.cache,
    `upload-preview-${Date.now()}-${Math.random().toString(36).slice(2)}${suffix}`,
  );
  try {
    await new File(sourceUri).copy(temp, { overwrite: true });
    return await videoFrame(temp.uri);
  } finally {
    try {
      if (temp.exists) temp.delete();
    } catch {
      // временный файл уже убран
    }
  }
}

async function render(sourceUri: string, kind: MediaKind): Promise<string | null> {
  const attempts =
    kind === 'video'
      ? sourceUri.startsWith('ph://')
        ? [imageFrame, videoFrame]
        : [videoFrame, imageFrame, copiedVideoFrame]
      : [imageFrame];
  for (const attempt of attempts) {
    try {
      return await attempt(sourceUri);
    } catch (error) {
      console.warn(`preview from ${sourceUri} failed:`, error);
    }
  }
  return null;
}

/** Сохраняет превью из медиатеки маленьким файлом на диск; null — оставляем прежний адрес. */
export async function saveUploadPreview(
  localId: string,
  sourceUri: string,
  kind: MediaKind,
): Promise<string | null> {
  if (!sourceUri || kind === 'audio') return null;
  const generated = await render(sourceUri, kind);
  if (!generated) return null;
  try {
    if (!folder().exists) folder().create({ intermediates: true, idempotent: true });
    const target = new File(folder(), `${safeId(localId)}.jpg`);
    if (target.exists) target.delete();
    await new File(generated).move(target, { overwrite: true });
    return target.uri;
  } catch (error) {
    console.warn(`preview for ${localId} could not be saved:`, error);
    return null;
  }
}

export function removeUploadPreview(localId: string): void {
  try {
    const target = new File(folder(), `${safeId(localId)}.jpg`);
    if (target.exists) target.delete();
  } catch (error) {
    console.warn(`preview for ${localId} could not be removed:`, error);
  }
}

export function clearUploadPreviews(): void {
  try {
    const root = folder();
    if (root.exists) root.delete();
  } catch (error) {
    console.warn('upload previews could not be cleared:', error);
  }
}
