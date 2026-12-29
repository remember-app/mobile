import type { AnalysisResponse, MediaKind } from './media';

export type AnalyzeItemsRequest = {
  itemIds: string[];
  force?: boolean;
};

export type AnalyzeItemsResponse = {
  queued: number;
  estimate: number;
  maximum: number;
};

export type AnalysisJobStatus = 'queued' | 'running' | 'done' | 'failed';

export type AnalysisJobResponse = {
  itemId: string;
  mediaId: string;
  kind: MediaKind;
  status: AnalysisJobStatus;
  error: string | null;
  analysis: AnalysisResponse | null;
};

export type AnalysisJobsResponse = {
  items: AnalysisJobResponse[];
};
