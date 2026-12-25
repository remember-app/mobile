import type { ImageSource } from 'expo-image';

import { PhotoLayers } from './photo-layers';
import { useViewerScene } from './scene';

type Props = {
  photoId: string;
  at: number;
  active: boolean;
  original?: string | null;
  preview?: ImageSource | string | null;
  source: ImageSource | string | null;
  group?: string | null;
  cloud?: boolean;
  onDimensions?: (width: number, height: number) => void;
};

export function PhotoPage({
  photoId,
  at,
  active,
  original,
  preview,
  source,
  group,
  cloud,
  onDimensions,
}: Props) {
  const scene = useViewerScene();
  const hd =
    active && scene && at === scene.hdIndex ? (original ?? scene.details[photoId] ?? null) : null;
  return (
    <PhotoLayers
      preview={preview}
      source={source}
      hd={hd}
      group={group}
      cloud={cloud}
      quality={scene ? scene.qualityOn : true}
      onDimensions={onDimensions}
    />
  );
}
