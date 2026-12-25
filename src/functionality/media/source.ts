import { onSignOut, requireToken } from '@/functionality/auth/session';
import { itemLinks } from '@/integrations/api';
import { cachedFile, downloadKeyOf, keepFile } from '@/integrations/files/media-cache';
import { hasVariant, type Item, type ItemLinkVariant } from '@/models';
import type { ProjectId, ProjectItemId } from '@/types/id';

type Link = { url: string; expiresAt: number };

const links = new Map<string, Link>();
const inFlight = new Map<string, Promise<string | null>>();

// Ссылка на проигрываемый ролик живёт меньше, чем долгий просмотр: обновляем заранее.
const PLAYBACK_MARGIN_MS = 120_000;
const LINK_MARGIN_MS = 30_000;
// Сервер принимает до двухсот ссылок за запрос.
const LINK_BATCH = 200;

function linkFor(
  projectId: ProjectId,
  itemId: ProjectItemId,
  variant: ItemLinkVariant,
  force: boolean,
  marginMs: number,
): Promise<string | null> {
  const key = `${itemId}:${variant}`;
  if (force) links.delete(key);
  const known = links.get(key);
  if (known && known.expiresAt > Date.now() + marginMs) return Promise.resolve(known.url);
  const running = inFlight.get(key);
  if (running) return running;
  const request = itemLinks(requireToken(), projectId, [{ itemId, variant }])
    .then((issued) => {
      const fresh = issued.find((entry) => entry.variant === variant);
      if (!fresh) return null;
      links.set(key, { url: fresh.url, expiresAt: new Date(fresh.expiresAt).getTime() });
      return fresh.url;
    })
    .catch((error) => {
      console.warn(`link for ${itemId} ${variant} could not be issued:`, error);
      return null;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

export function previewLink(item: Item, size: 'small' | 'middle'): string | null {
  return item.links[size];
}

export function resolveLink(
  item: Item,
  variant: ItemLinkVariant,
  force = false,
): Promise<string | null> {
  if (!hasVariant(item, variant)) return Promise.resolve(null);
  return linkFor(item.projectId, item.id, variant, force, LINK_MARGIN_MS);
}

/** Ссылки пачкой: один запрос на двести кадров вместо запроса на каждый. */
export async function resolveLinks(
  items: readonly Item[],
  variant: ItemLinkVariant,
): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  const missing: Item[] = [];
  for (const item of items) {
    if (!hasVariant(item, variant)) continue;
    const known = links.get(`${item.id}:${variant}`);
    if (known && known.expiresAt > Date.now() + LINK_MARGIN_MS) {
      found[item.id] = known.url;
      continue;
    }
    missing.push(item);
  }
  const byProject = new Map<ProjectId, Item[]>();
  for (const item of missing) {
    const group = byProject.get(item.projectId);
    if (group) group.push(item);
    else byProject.set(item.projectId, [item]);
  }
  const batches: Promise<void>[] = [];
  for (const [projectId, group] of byProject) {
    for (let at = 0; at < group.length; at += LINK_BATCH) {
      batches.push(issueBatch(projectId, group.slice(at, at + LINK_BATCH), variant, found));
    }
  }
  await Promise.all(batches);
  return found;
}

async function issueBatch(
  projectId: ProjectId,
  items: readonly Item[],
  variant: ItemLinkVariant,
  found: Record<string, string>,
): Promise<void> {
  try {
    const issued = await itemLinks(
      requireToken(),
      projectId,
      items.map((item) => ({ itemId: item.id, variant })),
    );
    for (const entry of issued) {
      if (entry.variant !== variant) continue;
      links.set(`${entry.itemId}:${variant}`, {
        url: entry.url,
        expiresAt: new Date(entry.expiresAt).getTime(),
      });
      found[entry.itemId] = entry.url;
    }
  } catch (error) {
    console.warn(`${variant} links for ${projectId} could not be issued:`, error);
  }
}

/** Ссылка на ролик — в момент открытия: к этому времени прежняя уже могла протухнуть. */
export function playbackLink(
  projectId: ProjectId,
  itemId: ProjectItemId,
  force = false,
): Promise<string | null> {
  return linkFor(projectId, itemId, 'playback', force, PLAYBACK_MARGIN_MS);
}

function mediaIdOf(item: Item, variant: ItemLinkVariant): string | null {
  if (variant === 'original') return item.variants.original;
  if (variant === 'large') return item.variants.previews.large ?? null;
  return item.variants.compressed;
}

function extensionOf(item: Item, variant: ItemLinkVariant): string {
  if (variant === 'large' || variant === 'detail') return 'jpg';
  if (variant === 'playback') return item.kind === 'audio' ? 'm4a' : 'mp4';
  return item.media.format;
}

function fileOf(item: Item, variant: ItemLinkVariant) {
  const id = mediaIdOf(item, variant);
  if (!id || !hasVariant(item, variant)) return null;
  return { id, ext: extensionOf(item, variant), group: item.projectId };
}

export function variantKey(item: Item, variant: ItemLinkVariant): string | null {
  const file = fileOf(item, variant);
  return file ? downloadKeyOf(file) : null;
}

/** Сжатая версия кадра: то, чем делимся и что показываем до оригинала. */
export function compressedVariantOf(item: Item): ItemLinkVariant {
  return item.kind === 'photo' ? 'detail' : 'playback';
}

export function cachedVariant(item: Item, variant: ItemLinkVariant): string | null {
  const file = fileOf(item, variant);
  return file ? cachedFile(file) : null;
}

export function keepVariant(
  item: Item,
  variant: ItemLinkVariant,
  priority = 0,
  onProgress?: (progress: { bytesWritten: number; totalBytes: number }) => void,
): Promise<string | null> {
  const file = fileOf(item, variant);
  if (!file) return Promise.resolve(null);
  return keepFile({ ...file, priority }, (fresh) => resolveLink(item, variant, fresh), onProgress);
}

export function forgetLinks(itemId?: string): void {
  if (itemId === undefined) {
    links.clear();
    return;
  }
  for (const key of links.keys()) {
    if (key.startsWith(`${itemId}:`)) links.delete(key);
  }
}

onSignOut(() => links.clear());
