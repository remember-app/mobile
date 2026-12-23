import type { ImageSource } from 'expo-image';

export type ViewerPhoto = {
  id: string;
  projectId?: string | null;
  source: ImageSource | string | null;
  thumb?: ImageSource | string | null;
  original?: string | null;
  width?: number;
  height?: number;
  video?: boolean;
  playbackUrl?: string | null;
  capturedAt?: Date | null;
  /** Кадр из фототеки, оригинал которого лежит в iCloud. */
  cloud?: boolean;
};

export type Box = { width: number; height: number };

export type Target = Box & { left: number; top: number };
