import type { DeriveStatus, Item, ItemLinkVariant, Media } from '@/models';
import type { CursorPage } from '@/types/api';
import type { MediaId, ProjectId, ProjectItemId } from '@/types/id';

import { query, request } from './client';
import { toCursorPage, toItem, toMedia } from './map';
import type { CursorPageWire, ItemLinksWire, ItemViewsWire, ItemWire, MediaWire } from './wire';

export function listGallery(
  token: string,
  projectId: ProjectId,
  page: { limit?: number; cursor?: string } = {},
): Promise<CursorPage<Item>> {
  return request<CursorPageWire<ItemWire>>(`/v1/projects/${projectId}/gallery${query(page)}`, {
    token,
  }).then((wire) => toCursorPage(wire, toItem));
}

export function getItem(token: string, projectId: ProjectId, itemId: ProjectItemId): Promise<Item> {
  return request<ItemWire>(`/v1/projects/${projectId}/items/${itemId}`, { token }).then(toItem);
}

export function itemViews(
  token: string,
  projectId: ProjectId,
  itemIds: ProjectItemId[],
): Promise<Item[]> {
  return request<ItemViewsWire>(`/v1/projects/${projectId}/items/views`, {
    method: 'POST',
    body: { itemIds },
    token,
  }).then((wire) => wire.items.map(toItem));
}

export function itemLinks(
  token: string,
  projectId: ProjectId,
  items: { itemId: ProjectItemId; variant: ItemLinkVariant }[],
): Promise<ItemLinksWire['items']> {
  return request<ItemLinksWire>(`/v1/projects/${projectId}/download-links`, {
    method: 'POST',
    body: { items },
    token,
  }).then((wire) => wire.items);
}

export type MediaPatch =
  | { capturedAt?: string | null }
  | { capturedAt?: string | null; latitude: number | null; longitude: number | null };

export function updateMedia(
  token: string,
  projectId: ProjectId,
  mediaId: MediaId,
  patch: MediaPatch,
): Promise<Media> {
  return request<MediaWire>(`/v1/projects/${projectId}/media/${mediaId}`, {
    method: 'PATCH',
    body: patch,
    token,
  }).then(toMedia);
}

export function deleteMedia(
  token: string,
  projectId: ProjectId,
  mediaId: MediaId,
): Promise<{ ok: true }> {
  return request(`/v1/projects/${projectId}/media/${mediaId}`, { method: 'DELETE', token });
}

export function updateItemComment(
  token: string,
  projectId: ProjectId,
  itemId: ProjectItemId,
  comment: string | null,
): Promise<Item> {
  return request<ItemWire>(`/v1/projects/${projectId}/items/${itemId}`, {
    method: 'PATCH',
    body: { comment },
    token,
  }).then(toItem);
}

export function retryDerive(
  token: string,
  projectId: ProjectId,
  itemId: ProjectItemId,
): Promise<DeriveStatus> {
  return request<{ derive: DeriveStatus }>(`/v1/projects/${projectId}/items/${itemId}/derive`, {
    method: 'POST',
    token,
  }).then((wire) => wire.derive);
}
