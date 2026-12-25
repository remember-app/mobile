import type { MediaKind, Upload, UploadComplete, UploadedPart, UploadPlan } from '@/models';
import type { CursorPage } from '@/types/api';
import type { ProjectId, ProjectItemId, UploadId, UserId } from '@/types/id';

import { query, request } from './client';
import { toCursorPage, toUpload, toUploadComplete, toUploadPlan } from './map';
import type { CursorPageWire, UploadCompleteWire, UploadPlanWire, UploadWire } from './wire';

export type NewUpload = {
  kind: MediaKind;
  sizeBytes?: number;
  fileName: string;
  capturedAt?: string | null;
  durationSeconds?: number | null;
};

export function listUploads(
  token: string,
  projectId: ProjectId,
  page: { userId?: UserId; limit?: number; cursor?: string } = {},
): Promise<CursorPage<Upload>> {
  return request<CursorPageWire<UploadWire>>(`/v1/projects/${projectId}/uploads${query(page)}`, {
    token,
  }).then((wire) => toCursorPage(wire, toUpload));
}

const uploadsOf = (projectId: ProjectId | null): string =>
  projectId === null ? '/v1/uploads' : `/v1/projects/${projectId}/uploads`;

export function startUpload(
  token: string,
  projectId: ProjectId | null,
  input: NewUpload,
): Promise<UploadPlan> {
  return request<UploadPlanWire>(uploadsOf(projectId), {
    method: 'POST',
    body: input,
    token,
  }).then(toUploadPlan);
}

export function resumeUpload(
  token: string,
  projectId: ProjectId | null,
  uploadId: UploadId,
): Promise<UploadPlan> {
  return request<UploadPlanWire>(`${uploadsOf(projectId)}/${uploadId}`, {
    token,
  }).then(toUploadPlan);
}

export function completeUpload(
  token: string,
  projectId: ProjectId | null,
  uploadId: UploadId,
  parts: UploadedPart[],
): Promise<UploadComplete> {
  return request<UploadCompleteWire>(`${uploadsOf(projectId)}/${uploadId}/complete`, {
    method: 'POST',
    body: { parts },
    token,
  }).then(toUploadComplete);
}

/** Ссылки на части по требованию: нужны, когда размер файла заранее неизвестен. */
export function uploadPartUrls(
  token: string,
  projectId: ProjectId | null,
  uploadId: UploadId,
  from: number,
  to: number,
): Promise<string[]> {
  return request<{ parts: string[] }>(`${uploadsOf(projectId)}/${uploadId}/parts`, {
    method: 'POST',
    body: { from, to },
    token,
  }).then((result) => result.parts);
}

/** Возвращает дубликат в воспоминание: файл уже в хранилище, повторно его не отправляем. */
export function keepDuplicate(
  token: string,
  projectId: ProjectId,
  uploadId: UploadId,
): Promise<ProjectItemId> {
  return request<{ itemId: ProjectItemId }>(`/v1/projects/${projectId}/uploads/${uploadId}/keep`, {
    method: 'POST',
    token,
  }).then((result) => result.itemId);
}

export function cancelUpload(
  token: string,
  projectId: ProjectId | null,
  uploadId: UploadId,
  purge = false,
): Promise<{ ok: true }> {
  return request(`${uploadsOf(projectId)}/${uploadId}${purge ? '?purge=1' : ''}`, {
    method: 'DELETE',
    token,
  });
}
