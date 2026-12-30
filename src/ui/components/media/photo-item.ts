import { localPlaybackOf, previewLink } from '@/functionality';
import type { DeviceAsset } from '@/integrations/media-library';
import { type Item, itemDate, itemThumb } from '@/models';
import { videoDuration } from '@/ui/format';
import type { GalleryMedia } from '@/ui/gallery-media';

import type { Photo } from './photo-grid';
import type { ViewerPhoto } from './viewer/types';

export function tileOf(item: Item, media?: GalleryMedia): Photo {
  const small = previewLink(item, 'small');
  const middle = previewLink(item, 'middle');
  return {
    id: item.id,
    projectId: item.projectId,
    source: itemThumb(item),
    preview: small ?? middle,
    viewerSource: (item.kind === 'photo' ? media?.large[item.id] : undefined) ?? middle ?? small,
    original: null,
    video: item.kind === 'video',
    playbackUrl: item.kind === 'video' ? (localPlaybackOf(item.id) ?? null) : null,
    duration: item.kind === 'video' ? item.media.meta.duration : null,
    note: item.kind === 'video' ? videoDuration(item.media.meta.duration) : undefined,
    width: item.media.meta.dimensions?.width,
    height: item.media.meta.dimensions?.height,
    capturedAt: itemDate(item),
    derive: item.derive,
  };
}

export function viewerOf(item: Item, media?: GalleryMedia): ViewerPhoto {
  const small = previewLink(item, 'small');
  const middle = previewLink(item, 'middle');
  const large = item.kind === 'photo' ? media?.large[item.id] : undefined;
  return {
    id: item.id,
    projectId: item.projectId,
    preview: itemThumb(item),
    source: large ?? middle ?? small,
    thumb: small ?? middle,
    original: null,
    video: item.kind === 'video',
    playbackUrl: item.kind === 'video' ? (localPlaybackOf(item.id) ?? null) : null,
    duration: item.kind === 'video' ? item.media.meta.duration : null,
    width: item.media.meta.dimensions?.width,
    height: item.media.meta.dimensions?.height,
    capturedAt: itemDate(item),
    derive: item.derive,
  };
}

export function deviceTileOf(asset: DeviceAsset): Photo {
  const video = asset.kind === 'video';
  return {
    id: asset.id,
    source: asset.uri,
    photoLibrary: asset.uri.startsWith('ph://'),
    video,
    playbackUrl: video ? asset.uri : null,
    duration: video ? asset.duration : null,
    note: video ? videoDuration(asset.duration) : undefined,
    width: asset.width,
    height: asset.height,
    capturedAt: new Date(asset.createdAt),
  };
}

export function deviceViewerOf(asset: DeviceAsset): ViewerPhoto {
  const video = asset.kind === 'video';
  return {
    id: asset.id,
    preview: asset.uri,
    source: asset.uri,
    thumb: asset.uri,
    cloud: asset.uri.startsWith('ph://'),
    video,
    playbackUrl: video ? asset.uri : null,
    duration: video ? asset.duration : null,
    width: asset.width,
    height: asset.height,
    capturedAt: new Date(asset.createdAt),
  };
}
