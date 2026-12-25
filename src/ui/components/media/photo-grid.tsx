import { FlashList, type FlashListRef } from '@shopify/flash-list';
import type { ImageSource } from 'expo-image';
import {
  type ComponentRef,
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { cachedUrl, DOWNLOAD_PRIORITY, keepUrl } from '@/integrations/files/media-cache';
import type { DeriveStatus } from '@/models';
import { useTheme } from '@/ui/theme';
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
const PULL_DISTANCE = 24;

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
  /** Кадр из фототеки: если превью не пришло, покажем облачко вместо пустой плитки. */
  photoLibrary?: boolean;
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
  /** С какого края приходят старшие кадры: по умолчанию сверху. */
  olderAt?: 'start' | 'end';
  /** Насколько список отведён от нижнего края: 0 — виден конец списка. */
  onScroll?: (offset: number) => void;
  refresh?: () => unknown;
};

type ListItem = { key: string; index: number; photo: Photo | null };

export const PHOTO_GAP = 2;

const keyOf = (photo: Photo): string => photo.key ?? photo.id;

function sourceUrl(source: Photo['source']): string | null {
  if (!source) return null;
  if (typeof source === 'string') return source;
  if (typeof source === 'number') return null;
  if (Array.isArray(source)) {
    for (const item of source) {
      const uri = sourceUrl(item as Photo['source']);
      if (uri) return uri;
    }
    return null;
  }
  if ('uri' in source) return source.uri ?? null;
  return null;
}

function prefetchPreview(photo: Photo | undefined): void {
  if (!photo || photo.upload) return;
  const uri = sourceUrl(photo.source);
  if (!uri || !/^https?:/i.test(uri)) return;
  const group = photo.projectId ?? null;
  if (cachedUrl(uri, group)) return;
  void keepUrl(uri, group, 'misc', DOWNLOAD_PRIORITY.neighbor);
}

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
  olderAt = 'start',
  onScroll,
  refresh,
}: Props) {
  const { color } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const pullRef = useRef<(() => void) | null>(null);
  pullRef.current = refresh
    ? () => {
        if (refreshingRef.current) return;
        refreshingRef.current = true;
        setRefreshing(true);
        void Promise.resolve(refresh()).finally(() => {
          refreshingRef.current = false;
          setRefreshing(false);
        });
      }
    : null;
  const topPad = padding?.top ?? 0;
  const bottomPad = padding?.bottom ?? 0;
  const { width } = useWindowDimensions();
  const pitch = width / PHOTO_COLUMNS;
  const list = useRef<FlashListRef<ListItem>>(null);
  const cells = useRef(new Map<string, ComponentRef<typeof View> | null>());
  const prepared = useRef(new Map<string, Rect>());
  const visibleRange = useRef<{ min: number; max: number } | null>(null);
  const hiddenRef = useRef(false);
  hiddenRef.current = blankIndex !== null;

  const prefetchNeighbors = useCallback((min: number, max: number) => {
    const current = visibleRange.current;
    if (current && current.min === min && current.max === max) return;
    visibleRange.current = { min, max };
    const list = photosRef.current;
    for (let index = Math.max(0, min - PHOTO_COLUMNS); index < min; index += 1) {
      prefetchPreview(list[index]);
    }
    for (let index = max + 1; index <= Math.min(list.length - 1, max + PHOTO_COLUMNS); index += 1) {
      prefetchPreview(list[index]);
    }
  }, []);

  const onViewable = useCallback(
    (info: { viewableItems: { item: ListItem; isViewable: boolean }[] }) => {
      if (hiddenRef.current) return;
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (const token of info.viewableItems) {
        if (!token.isViewable) continue;
        const index = token.item.index;
        if (index < 0) continue;
        if (index < min) min = index;
        if (index > max) max = index;
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) return;
      prefetchNeighbors(min, max);
    },
    [prefetchNeighbors],
  );

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 1 }).current;

  const layout = useMemo(() => {
    const count = photos.length;
    // Пустые клетки в начале первого ряда сдвигают сетку так, чтобы последний ряд
    // был полным, а конец списка стоял в правом нижнем углу.
    const lead = (PHOTO_COLUMNS - (count % PHOTO_COLUMNS)) % PHOTO_COLUMNS;
    const rows = Math.ceil((count + lead) / PHOTO_COLUMNS);
    // Список перевёрнут: первый ряд данных — нижний ряд на экране. Тогда старшие
    // страницы дописываются в конец и не сдвигают ни одну уже показанную плитку.
    const mirrored = Platform.OS === 'android';
    const items: ListItem[] = [];
    const at = new Map<number, number>();
    for (let dataRow = 0; dataRow < rows; dataRow += 1) {
      const displayRow = rows - 1 - dataRow;
      const cells: ListItem[] = [];
      for (let visualCol = 0; visualCol < PHOTO_COLUMNS; visualCol += 1) {
        const index = displayRow * PHOTO_COLUMNS + visualCol - lead;
        const photo = index >= 0 && index < count ? photos[index] : undefined;
        const dataCol = mirrored ? PHOTO_COLUMNS - 1 - visualCol : visualCol;
        cells[dataCol] = photo
          ? { key: keyOf(photo), index, photo }
          : { key: `gap:${dataRow}:${visualCol}`, index: -1, photo: null };
      }
      for (const item of cells) {
        if (item.index >= 0) at.set(item.index, items.length);
        items.push(item);
      }
    }
    return { data: items, at, lead, count };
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
  const contentHeightRef = useRef(0);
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
      count: layoutRef.current.count,
      lead: layoutRef.current.lead,
    };
  }, []);

  const applyRange = useCallback((lo: number, hi: number) => {
    const state = dragRef.current;
    const photosNow = photosRef.current;
    for (const position of state.applied) {
      if (position >= lo && position <= hi) continue;
      state.applied.delete(position);
      if (!photosNow[position]) continue;
      onSelectRef.current?.(position, state.baseline.get(position) === true);
    }
    for (let position = lo; position <= hi; position += 1) {
      if (state.applied.has(position)) continue;
      const photo = photosNow[position];
      if (!photo) continue;
      let original = state.baseline.get(position);
      if (original === undefined) {
        original = photo.selected === true;
        state.baseline.set(position, original);
      }
      let chosen = state.chosen;
      if (chosen === null) {
        chosen = !original;
        state.chosen = chosen;
      }
      state.applied.add(position);
      onSelectRef.current?.(position, chosen);
    }
  }, []);

  const updateRange = useCallback(
    (x: number, y: number) => {
      const state = dragRef.current;
      const metrics = metricsNow();
      if (state.anchor === null) {
        const strict = cellPoint(x, y, metrics);
        const start = strict === null ? null : cellPosition(strict, metrics);
        if (start === null) return;
        state.anchor = start;
        if (state.chosen === null) {
          const photo = photosRef.current[start];
          if (photo) state.chosen = photo.selected !== true;
        }
      }
      const point = clampedCellPoint(x, y, metrics);
      const end = point === null ? null : cellPosition(point, metrics);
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
      state.anchor = down === null ? null : cellPosition(down, metrics);
      state.chosen = null;
      state.applied.clear();
      state.baseline.clear();
      state.point = { x, y };
      state.lastTime = 0;
      if (state.anchor !== null) {
        const photo = photosRef.current[state.anchor];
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
            const rows = Math.ceil((now.count + now.lead) / now.columns);
            const contentHeight =
              contentHeightRef.current || now.start + rows * now.pitch + endRef.current;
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
        target.measureInWindow((x, y, w, h) =>
          done({ x, y, width: w - PHOTO_GAP, height: h - PHOTO_GAP }),
        );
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

  // Прямоугольник плитки читаем в фоне ещё на касании: на отпускании он уже готов,
  // и просмотрщик открывается без лишнего нативного запроса на критическом пути.
  const prepareTile = (photo: Photo) => {
    const key = keyOf(photo);
    const node = cells.current.get(key);
    if (!node) return;
    node.measureInWindow((x, y, w, h) => {
      prepared.current.set(key, { x, y, width: w - PHOTO_GAP, height: h - PHOTO_GAP });
    });
  };

  const openTile = (index: number, photo: Photo) => {
    const key = keyOf(photo);
    const known = prepared.current.get(key);
    if (known) {
      prepared.current.delete(key);
      onOpen(index, known);
      return;
    }
    const node = cells.current.get(key);
    if (!node) {
      onOpen(index);
      return;
    }
    node.measureInWindow((x, y, w, h) =>
      onOpen(index, { x, y, width: w - PHOTO_GAP, height: h - PHOTO_GAP }),
    );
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
          numColumns={PHOTO_COLUMNS}
          keyExtractor={(item) => item.key}
          inverted
          maintainVisibleContentPosition={{ disabled: true }}
          onStartReached={olderAt === 'end' ? onLoadOlder : undefined}
          onStartReachedThreshold={olderAt === 'end' ? 2 : undefined}
          onEndReached={olderAt === 'start' ? onLoadOlder : undefined}
          onEndReachedThreshold={olderAt === 'start' ? 2 : undefined}
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewable}
          onScroll={(event) => {
            const offset = event.nativeEvent.contentOffset.y;
            scrollRef.current = offset;
            const content = event.nativeEvent.contentSize.height;
            contentHeightRef.current = content;
            onScroll?.(offset);
          }}
          onScrollEndDrag={(event) => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
            // Список перевёрнут: его верх визуально — конец содержимого.
            const max = Math.max(0, contentSize.height - layoutMeasurement.height);
            if (contentOffset.y > max + PULL_DISTANCE) pullRef.current?.();
          }}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingTop: bottomPad, paddingBottom: topPad }}
          style={styles.list}
          renderItem={({ item }) => {
            const { photo, index } = item;
            if (!photo) return <View style={{ height: pitch }} />;
            return (
              <View
                ref={(node) => {
                  if (node) cells.current.set(item.key, node);
                  else cells.current.delete(item.key);
                }}
                style={{ height: pitch, paddingRight: PHOTO_GAP, paddingBottom: PHOTO_GAP }}
              >
                {/* Плитка остаётся видимой под просмотрщиком: с неё взлетает кадр,
                    и он же садится обратно на её место. */}
                <View style={styles.cell}>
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
                    photoLibrary={photo.photoLibrary}
                    derive={photo.derive}
                    onPressIn={() => prepareTile(photo)}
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
              </View>
            );
          }}
        />
        {refreshing ? (
          <ActivityIndicator
            pointerEvents="none"
            color={color.muted}
            style={[styles.refresh, { top: Math.max(12, topPad - 44) }]}
          />
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  refresh: { position: 'absolute', alignSelf: 'center', zIndex: 5 },
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  list: {
    flex: 1,
  },
  cell: {
    flex: 1,
  },
});
