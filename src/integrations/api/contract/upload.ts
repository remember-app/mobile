import type { CursorPageResponse } from './common';
import type { MediaKind } from './media';
import type { PublicUserResponse } from './user';

export type UploadStatus = 'pending' | 'uploading' | 'completed' | 'failed' | 'duplicate';

export type DeriveStatus = 'queued' | 'running' | 'done' | 'failed';

export type UploadFileResponse = {
  name: string;
  format: string;
  bytes: number;
};

export type UploadFailureResponse = {
  code: string | null;
  message: string | null;
};

export type UploadResponse = {
  id: string;
  projectId: string | null;
  kind: MediaKind;
  file: UploadFileResponse;
  status: UploadStatus;
  derive: DeriveStatus | null;
  failure: UploadFailureResponse | null;
  mediaId: string | null;
  uploader: PublicUserResponse | null;
  createdAt: string;
};

export type UploadsPageResponse = CursorPageResponse<UploadResponse>;

export type StartUploadRequest = {
  kind: MediaKind;
  sizeBytes?: number;
  fileName: string;
};

export type CompleteUploadRequest = {
  parts: {
    part_number: number;
    etag: string;
  }[];
};

export type UploadPartUrlsRequest = {
  from: number;
  to: number;
};

export type UploadPartUrlsResponse = {
  parts: string[];
};

export type UploadPlanResponse = {
  id: string;
  path: string;
  partBytes: number;
  parts: string[];
};

export type UploadCompleteResponse = {
  mediaId: string;
  itemId: string;
  status: 'processing';
};
