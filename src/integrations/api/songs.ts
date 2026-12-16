import type { Song, SongWithUrl } from '@/models';
import type { Page } from '@/types/api';
import type { MediaId, ProjectId, SongId } from '@/types/id';

import { query, request } from './client';
import { toPage, toSong, toSongWithUrl } from './map';
import type { GenerateSongWire, OffsetPageWire, SongWire, SongWithUrlWire } from './wire';

export function listLibrarySongs(
  token: string,
  page: { limit?: number; offset?: number } = {},
): Promise<Page<Song>> {
  return request<OffsetPageWire<SongWire>>(`/v1/songs/library${query(page)}`, { token }).then(
    (wire) => toPage(wire, toSong),
  );
}

export function listMySongs(
  token: string,
  page: { limit?: number; offset?: number } = {},
): Promise<Page<Song>> {
  return request<OffsetPageWire<SongWire>>(`/v1/songs/mine${query(page)}`, { token }).then((wire) =>
    toPage(wire, toSong),
  );
}

export function listProjectSongs(
  token: string,
  projectId: ProjectId,
  page: { limit?: number; offset?: number } = {},
): Promise<Page<Song>> {
  return request<OffsetPageWire<SongWire>>(`/v1/projects/${projectId}/songs${query(page)}`, {
    token,
  }).then((wire) => toPage(wire, toSong));
}

export function createSong(
  token: string,
  projectId: ProjectId,
  input: {
    name: string;
    author: string;
    originalId: MediaId;
    coverId?: MediaId | null;
    previewCoverId?: MediaId | null;
  },
): Promise<Song> {
  return request<SongWire>(`/v1/projects/${projectId}/songs`, {
    method: 'POST',
    body: input,
    token,
  }).then(toSong);
}

export function generateSong(
  token: string,
  projectId: ProjectId,
  input: { seconds: number; prompt: string | null; payFrom: 'project' | 'user' },
): Promise<Song> {
  return request<GenerateSongWire>(`/v1/projects/${projectId}/songs/generate`, {
    method: 'POST',
    body: input,
    token,
  }).then((wire) => toSong(wire.song));
}

export function createOwnSong(
  token: string,
  input: {
    name: string;
    author?: string | null;
    originalId: MediaId;
    coverId?: MediaId | null;
    previewCoverId?: MediaId | null;
  },
): Promise<Song> {
  return request<SongWire>('/v1/songs', {
    method: 'POST',
    body: input,
    token,
  }).then(toSong);
}

export function updateSong(
  token: string,
  songId: SongId,
  patch: {
    name?: string;
    author?: string | null;
    coverId?: MediaId | null;
    previewCoverId?: MediaId | null;
  },
): Promise<Song> {
  return request<SongWire>(`/v1/songs/${songId}`, {
    method: 'PATCH',
    body: patch,
    token,
  }).then(toSong);
}

export function getSong(token: string, songId: SongId): Promise<SongWithUrl> {
  return request<SongWithUrlWire>(`/v1/songs/${songId}`, { token }).then(toSongWithUrl);
}

export function attachSong(token: string, projectId: ProjectId, songId: SongId): Promise<Song> {
  return request<SongWire>(`/v1/projects/${projectId}/songs/${songId}`, {
    method: 'POST',
    token,
  }).then(toSong);
}

export function detachSong(
  token: string,
  projectId: ProjectId,
  songId: SongId,
): Promise<{ ok: true }> {
  return request(`/v1/projects/${projectId}/songs/${songId}`, { method: 'DELETE', token });
}

export function deleteOwnSong(token: string, songId: SongId): Promise<{ ok: true }> {
  return request(`/v1/songs/${songId}`, { method: 'DELETE', token });
}
