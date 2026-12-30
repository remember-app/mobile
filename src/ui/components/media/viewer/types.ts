import type { ImageSource } from 'expo-image';

import type { DeriveStatus } from '@/models';

export type ViewerPhoto = {
  id: string;
  projectId?: string | null;
  /** Кадр, который уже показан на плитке: с него начинается перелёт и первый слой просмотрщика. */
  preview?: ImageSource | string | null;
  /** Более качественная версия того же кадра, проявляется поверх по готовности. */
  source: ImageSource | string | null;
  thumb?: ImageSource | string | null;
  original?: string | null;
  width?: number;
  height?: number;
  video?: boolean;
  playbackUrl?: string | null;
  /** Длительность из метаданных: показывается сразу, плеер потом её уточняет. */
  duration?: number | null;
  capturedAt?: Date | null;
  /** Кадр из фототеки, оригинал которого лежит в iCloud. */
  cloud?: boolean;
  derive?: DeriveStatus | null;
};

export type Box = { width: number; height: number };
