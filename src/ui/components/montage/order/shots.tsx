import type { MutableRefObject } from 'react';

import { space } from '@/ui/theme';

import { type MeasureTile, type Photo, PhotoGrid, type Rect } from '../../media/photo-grid';
import { OrderPage } from './wizard';

export function ShotsPage({
  photos,
  blankIndex,
  measureRef,
  onOpen,
  onSelect,
  onRequire,
  onScroll,
  onLoadOlder,
  olderAt,
  width,
  height,
  top,
  bottom,
}: {
  photos: readonly Photo[];
  blankIndex: number | null;
  measureRef?: MutableRefObject<MeasureTile | null>;
  onOpen: (index: number, rect?: Rect) => void;
  onSelect: (index: number, selected: boolean) => void;
  onRequire: (index: number) => void;
  onScroll?: (offset: number) => void;
  onLoadOlder?: () => void;
  olderAt?: 'start' | 'end';
  width: number;
  height: number;
  top: number;
  bottom: number;
}) {
  return (
    <OrderPage width={width} height={height}>
      <PhotoGrid
        photos={photos}
        selecting
        onOpen={onOpen}
        onSelect={onSelect}
        onRequire={onRequire}
        onScroll={onScroll}
        onLoadOlder={onLoadOlder}
        olderAt={olderAt}
        padding={{ top: top + space.s2, bottom }}
        blankIndex={blankIndex}
        measureRef={measureRef}
      />
    </OrderPage>
  );
}
