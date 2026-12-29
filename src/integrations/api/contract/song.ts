import type { PageResponse } from './common';

export type SongStatus = 'generating' | 'ready' | 'failed';

export type SongResponse = {
  id: string;
  name: string;
  author: string | null;
  originalId: string;
  compressedId: string | null;
  coverId: string | null;
  previewCoverId: string | null;
  coverUrl: string | null;
  previewCoverUrl: string | null;
  duration: number | null;
  uploadedBy: string | null;
  status: SongStatus;
  generated: boolean;
};

export type SongWithUrlResponse = SongResponse & {
  url: string;
};

export type SongsPageResponse = PageResponse<SongResponse>;

export type GenerateSongResponse = {
  song: SongResponse;
  charge: {
    estimate: number;
    maximum: number;
    actual: number | null;
    status: 'quoted' | 'charged' | 'cancelled';
  };
};
