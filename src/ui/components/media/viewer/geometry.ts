import { Image as RNImage } from 'react-native';
import type { Box, ViewerPhoto } from './types';

export function boxFor(
  media: { width: number; height: number } | null,
  width: number,
  height: number,
): Box {
  const ratio = media && media.width > 0 && media.height > 0 ? media.width / media.height : null;
  if (ratio === null) return { width, height };
  const fitted = Math.min(width, height * ratio);
  return { width: fitted, height: fitted / ratio };
}

export function mediaSize(photo: ViewerPhoto): { width: number; height: number } | null {
  if (photo.width && photo.height) return { width: photo.width, height: photo.height };
  if (typeof photo.source === 'number') {
    const asset = RNImage.resolveAssetSource(photo.source);
    if (asset?.width && asset?.height) return { width: asset.width, height: asset.height };
  }
  return null;
}

export const clamp = (value: number, min: number, max: number): number => {
  'worklet';
  return Math.min(Math.max(value, min), max);
};
