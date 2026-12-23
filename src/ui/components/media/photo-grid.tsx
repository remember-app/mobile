import { FlashList, type FlashListRef } from '@shopify/flash-list';
import type { ImageSource } from 'expo-image';
import {
  type ComponentRef,
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { DeriveStatus } from '@/models';
import { radius } from '@/ui/theme';

import {
  cellPoint,
  cellPosition,
  clampedCellPoint,
  type GridMetrics,
  rangeBounds,
} from './grid-geometry';
import { PhotoTile, type TileUpload } from './photo-tile';

export const PHOTO_COLUMNS = 3;

// Жест выбора срабатывает при боковом движении и уступает обычной прокрутке при вертикальном.
const DRAG_START_X = 8;
const DRAG_FAIL_Y = 10;
const AUTO_SCROLL_EDGE = 72;
const AUTO_SCROLL_SPEED = 900;

export type Photo = {
  id: string;
  /** Стабильный ключ плитки: загрузка и её кадр остаются одной плиткой. */
  key?: string;
  projectId?: string | null;
  source: ImageSource | string | null;
  viewerSource?: ImageSource | string | null;
  preview?: ImageSource | string | null;
  original?: string | null;
  video?: boolean;
  playbackUrl?: string | null;
  width?: number;
  height?: number;
  upload?: TileUpload;
  selected?: boolean;
  required?: boolean;
  accent?: boolean;
  frameColor?: string;
  note?: string;
  author?: string | null;
  authorAvatarUrl?: string | null;
  labelColors?: string[];
  capturedAt?: Date | null;
  /** Кадр из фототеки: сетка просит только локальную миниатюру. */
  localOnly?: boolean;
  derive?: DeriveStatus | null;
};

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type MeasureTile = (index: number, done: (rect: Rect) => void, center?: boolean) => void;

type Props = {
  photos: readonly Photo[];
  onOpen: (index: number, rect?: Rect) => void;
  selecting?: boolean;
  onSelect?: (index: number, selected: boolean) => void;
  onSelectingChange?: (selecting: boolean) => void;
  onRequire?: (index: number) => void;
  padding?: { top: number; bottom: number };
  blankIndex?: number | null;
  measureRef?: MutableRefObject<MeasureTile | null>;
  onLoadOlder?: () => void;
  onScroll?: (offset: number) => void;
};

type ListItem = { key: string; index: number; photo: Photo };

const GAP = 2;

const keyOf = (photo: Photo): string => photo.key ?? photo.id;

export function PhotoGrid({
  photos,
  onOpen,
  selecting = false,
  onSelect,
  onSelectingChange,
  onRequire,
  padding,
  blankIndex,
  measureRef,
  onLoadOlder,
  onScroll,
}: Props) {
  const topPad = padding?.top ?? 0;
  const bottomPad = padding?.bottom ?? 0;
  const { width } = useWindowDimensions();
  const pitch = width / PHOTO_COLUMNS;
  const list = useRef<FlashListRef<ListItem>>(null);
  const cells = useRef(new Map<string, ComponentRef<typeof View> | null>());

  const layout = useMemo(() => {
    const items: ListItem[] = [];
    const at = new Map<number, number>();
    for (let start = 0; start < photos.length; start += PHOTO_COLUMNS) {
      const row: ListItem[] = [];
      for (let index = start; index < Math.min(start + PHOTO_COLUMNS, photos.length); index += 1) {
        const photo = photos[index];
        if (photo) row.push({ key: keyOf(photo), index, photo });
      }
      row.reverse();
      for (const item of row) {
        at.set(item.index, items.length);
        items.push(item);
      }
    }
    return { data: items, at };
  }, [photos]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const pitchRef = useRef(pitch);
  pitchRef.current = pitch;
  const startRef = useRef(bottomPad);
  startRef.current = bottomPad;
  const endRef = useRef(topPad);
  endRef.current = topPad;
  const scrollRef = useRef(0);
  const viewRef = useRef({ width: 0, height: 0 });
  const dragRef = useRef<{
    active: boolean;
    anchor: number | null;
    chosen: boolean | null;
    applied: Set<number>;
    baseline: Map<number, boolean>;
    point: { x: number; y: number } | null;
    frame: number | null;
    lastTime: number;
  }>({
    active: false,
    anchor: null,
    chosen: null,
    applied: new Set(),
    baseline: new Map(),
    point: null,
    frame: null,
    lastTime: 0,
  });

  const metricsNow = useCallback((): GridMetrics => {
    const view = viewRef.current;
    return {
      width: view.width,
      height: view.height,
      columns: PHOTO_COLUMNS,
      pitch: pitchRef.current,
      start: startRef.current,
      scroll: scrollRef.current,
      count: layoutRef.current.data.length,
    };
  }, []);

  const applyRange = useCallback((lo: number, hi: number) => {
    const data = layoutRef.current.data;
    const state = dragRef.current;
    for (const position of state.applied) {
      if (position >= lo && position <= hi) continue;
      state.applied.delete(position);
      const item = data[position];
      if (!item) continue;
      onSelectRef.current?.(item.index, state.baseline.get(position) === true);
    }
    for (let position = lo; position <= hi; position += 1) {
      if (state.applied.has(position)) continue;
      const item = data[position];
      if (!item) continue;
      let original = state.baseline.get(position);
      if (original === undefined) {
        original = photosRef.current[item.index]?.selected === true;
        state.baseline.set(position, original);
      }
      let chosen = state.chosen;
      if (chosen === null) {
        chosen = !original;
        state.chosen = chosen;
      }
      state.applied.add(position);
      onSelectRef.current?.(item.index, chosen);
    }
  }, []);

  const updateRange = useCallback(
    (x: number, y: number) => {
      const state = dragRef.current;
      const metrics = metricsNow();
      if (state.anchor === null) {
        const strict = cellPoint(x, y, metrics);
        const start = strict === null ? null : cellPosition(strict, metrics.columns, metrics.count);
        if (start === null) return;
        state.anchor = start;
        if (state.chosen === null) {
          const item = layoutRef.current.data[start];
          const photo = item ? photosRef.current[item.index] : undefined;
          if (photo) state.chosen = photo.selected !== true;
        }
      }
      const point = clampedCellPoint(x, y, metrics);
      const end = point === null ? null : cellPosition(point, metrics.columns, metrics.count);
      if (end === null) return;
      const bounds = rangeBounds(state.anchor, end, metrics.count);
      if (bounds) applyRange(bounds.lo, bounds.hi);
    },
    [applyRange, metricsNow],
  );

  const stopFrame = useCallback(() => {
    const state = dragRef.current;
    if (state.frame !== null) {
      cancelAnimationFrame(state.frame);
      state.frame = null;
    }
  }, []);

  const startDrag = useCallback(
    (downX: number, downY: number, x: number, y: number) => {
      const state = dragRef.current;
      stopFrame();
      const metrics = metricsNow();
      state.active = true;
      const down = cellPoint(downX, downY, metrics);
      state.anchor = down === null ? null : cellPosition(down, metrics.columns, metrics.count);
      state.chosen = null;
      state.applied.clear();
      state.baseline.clear();
      state.point = { x, y };
      state.lastTime = 0;
      if (state.anchor !== null) {
        const item = layoutRef.current.data[state.anchor];
        const photo = item ? photosRef.current[item.index] : undefined;
        if (photo) state.chosen = photo.selected !== true;
      }
      updateRange(x, y);
      const tick = (time: number) => {
        const current = dragRef.current;
        if (!current.active) {
          current.frame = null;
          return;
        }
        const now = metricsNow();
        const elapsed =
          current.lastTime === 0
            ? 0
            : Math.min(0.05, Math.max(0, (time - current.lastTime) / 1000));
        current.lastTime = time;
        const point = current.point;
        if (point && now.height > 0 && elapsed > 0) {
          const edge = Math.min(AUTO_SCROLL_EDGE, now.height / 4);
          let direction = 0;
          let strength = 0;
          if (point.y < edge) {
            direction = 1;
            strength = (edge - point.y) / edge;
          } else if (point.y > now.height - edge) {
            direction = -1;
            strength = (point.y - (now.height - edge)) / edge;
          }
          if (direction !== 0) {
            const rows = Math.ceil(now.count / now.columns);
            const contentHeight = now.start + rows * now.pitch + endRef.current;
            const maxScroll = Math.max(0, contentHeight - now.height);
            const speed = AUTO_SCROLL_SPEED * (0.25 + 0.75 * Math.min(1, Math.max(0, strength)));
            const next = Math.min(Math.max(now.scroll + direction * speed * elapsed, 0), maxScroll);
            if (Math.abs(next - now.scroll) > 0.01) {
              scrollRef.current = next;
              list.current?.scrollToOffset({ offset: next, animated: false });
              updateRange(point.x, point.y);
            }
          }
        }
        current.frame = requestAnimationFrame(tick);
      };
      state.frame = requestAnimationFrame(tick);
    },
    [metricsNow, stopFrame, updateRange],
  );

  const paintMove = useCallback(
    (x: number, y: number) => {
      const state = dragRef.current;
      if (!state.active) return;
      state.point = { x, y };
      updateRange(x, y);
    },
    [updateRange],
  );

  const paintEnd = useCallback(() => {
    const state = dragRef.current;
    state.active = false;
    state.anchor = null;
    state.chosen = null;
    state.point = null;
    state.applied.clear();
    state.baseline.clear();
    stopFrame();
  }, [stopFrame]);

  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  const dragEnabled = Boolean(selecting && onSelect);
  const drag = useMemo(
    () =>
      Gesture.Pan()
        .enabled(dragEnabled)
        .maxPointers(1)
        .activeOffsetX([-DRAG_START_X, DRAG_START_X])
        .failOffsetY([-DRAG_FAIL_Y, DRAG_FAIL_Y])
        .onBegin((event) => {
          downX.value = event.x;
          downY.value = event.y;
        })
        .onStart((event) => {
          scheduleOnRN(startDrag, downX.value, downY.value, event.x, event.y);
        })
        .onUpdate((event) => {
          scheduleOnRN(paintMove, event.x, event.y);
        })
        .onFinalize(() => {
          scheduleOnRN(paintEnd);
        }),
    [downX, downY, dragEnabled, paintEnd, paintMove, startDrag],
  );

  useEffect(() => {
    if (!measureRef) return;
    measureRef.current = (index, done, center = blankIndex !== null) => {
      const photo = photos[index];
      const node = photo ? cells.current.get(keyOf(photo)) : null;
      const take = (target: ComponentRef<typeof View>) =>
        target.measureInWindow((x, y, w, h) => done({ x, y, width: w - GAP, height: h - GAP }));
      if (node && !center) {
        take(node);
        return;
      }
      const target = layout.at.get(index);
      if (target === undefined) return;
      const after = (attempt: number) => {
        requestAnimationFrame(() => {
          const next = photo ? cells.current.get(keyOf(photo)) : null;
          if (next) {
            take(next);
            return;
          }
          if (attempt < 4) after(attempt + 1);
        });
      };
      void list.current
        ?.scrollToIndex({ index: target, animated: false, viewPosition: center ? 0.5 : undefined })
        .then(
          () => after(0),
          () => undefined,
        );
    };
    return () => {
      measureRef.current = null;
    };
  }, [blankIndex, layout, measureRef, photos]);

  const openTile = (index: number, photo: Photo) => {
    const node = cells.current.get(keyOf(photo));
    if (!node) {
      onOpen(index);
      return;
    }
    node.measureInWindow((x, y, w, h) => onOpen(index, { x, y, width: w - GAP, height: h - GAP }));
  };

  return (
    <GestureDetector gesture={drag}>
      <View
        style={styles.root}
        onLayout={(event) => {
          viewRef.current.width = event.nativeEvent.layout.width;
          viewRef.current.height = event.nativeEvent.layout.height;
        }}
      >
        <FlashList
          ref={list}
          data={layout.data}
          extraData={blankIndex}
          numColumns={PHOTO_COLUMNS}
          keyExtractor={(item) => item.key}
          inverted
          maintainVisibleContentPosition={{ disabled: true }}
          onEndReached={onLoadOlder}
          onEndReachedThreshold={1}
          onScroll={(event) => {
            const offset = event.nativeEvent.contentOffset.y;
            scrollRef.current = offset;
            onScroll?.(offset);
          }}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingTop: bottomPad, paddingBottom: topPad }}
          style={styles.list}
          renderItem={({ item }) => {
            const { photo, index } = item;
            return (
              <View
                ref={(node) => {
                  if (node) cells.current.set(item.key, node);
                  else cells.current.delete(item.key);
                }}
                style={{ height: pitch, paddingRight: GAP, paddingBottom: GAP }}
              >
                {/* Плитка под просмотрщиком остаётся смонтированной: иначе на возврате
                    картинка создаётся заново и возврат дёргается. */}
                <View style={styles.cell}>
                  <View
                    pointerEvents={index === blankIndex ? 'none' : 'auto'}
                    style={[styles.cell, index === blankIndex ? styles.off : null]}
                  >
                    <PhotoTile
                      id={item.key}
                      group={photo.projectId}
                      source={photo.source}
                      upload={photo.upload}
                      selected={photo.selected}
                      required={photo.required}
                      onRequire={onRequire ? () => onRequire(index) : undefined}
                      accent={photo.accent}
                      frameColor={photo.frameColor}
                      note={photo.note}
                      author={photo.author}
                      authorAvatarUrl={photo.authorAvatarUrl}
                      labelColors={photo.labelColors}
                      localOnly={photo.localOnly}
                      derive={photo.derive}
                      onPress={() => {
                        if (selecting && onSelect) {
                          onSelect(index, photo.selected !== true);
                          return;
                        }
                        openTile(index, photo);
                      }}
                      onLongPress={() => {
                        if (selecting) {
                          openTile(index, photo);
                          return;
                        }
                        if (!onSelect || !onSelectingChange || photo.upload) return;
                        onSelectingChange(true);
                        onSelect(index, true);
                      }}
                    />
                  </View>
                  {index === blankIndex ? (
                    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.blank]} />
                  ) : null}
                </View>
              </View>
            );
          }}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  list: {
    flex: 1,
  },
  blank: {
    backgroundColor: '#000000',
    borderRadius: radius.tile,
  },
  cell: {
    flex: 1,
  },
  off: {
    opacity: 0,
  },
});
