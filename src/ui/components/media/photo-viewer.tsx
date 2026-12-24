import { setStatusBarHidden } from 'expo-status-bar';
import {
  Check,
  Download,
  Ellipsis,
  ImageDown,
  Image as ImageGlyph,
  Trash2,
} from 'lucide-react-native';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { type ScrollViewInstance, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  GestureViewer,
  type GestureViewerItemDimensionsResolver,
  type GestureViewerRenderItemInfo,
  useGestureViewerController,
  useGestureViewerEvent,
  useGestureViewerState,
} from 'react-native-gesture-image-viewer';
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import {
  cachedVariant,
  DOWNLOAD_PRIORITY,
  itemById,
  keepVariant,
  saveItemToPhone,
} from '@/functionality';
import { confirmAction } from '@/ui/confirm';
import { fullDay, time } from '@/ui/format';
import { BackButton, IconButton } from '@/ui/kit/controls/button';
import { Avatar } from '@/ui/kit/primitives/avatar';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { photo, radius, space, useTheme } from '@/ui/theme';
import { PhotoInfo } from './info/photo-info';
import type { Rect } from './photo-grid';
import { PhotoStrip, STRIP_PITCH } from './photo-strip';
import { boxFor, mediaSize, targetFor } from './viewer/geometry';
import { verticalGestures } from './viewer/gestures';
import { viewerLayout } from './viewer/layout';
import { PhotoPage } from './viewer/photo-page';
import type { ViewerPhoto } from './viewer/types';
import { type ActiveVideo, VideoControls } from './viewer/video-controls';
import { VideoPage } from './viewer/video-page';

export type { ViewerPhoto } from './viewer/types';

type Props = {
  photos: readonly ViewerPhoto[];
  initialIndex: number;
  origin?: Rect;
  onClose: () => void;
  onCloseStart?: () => void;
  /** Проявление экрана под кадром; по умолчанию кадр живёт без него. */
  reveal?: SharedValue<number>;
  onIndex?: (index: number) => void;
  onLoadMore?: () => void;
  /** С какого края ленты приходят старшие кадры: по умолчанию с начала. */
  olderAt?: 'start' | 'end';
  renderInfo?: (index: number) => ReactNode;
  author?: string;
  authorAvatarUrl?: string | null;
  onDelete?: (photo: ViewerPhoto) => void;
  selected?: boolean;
  onSelect?: () => void;
};

type Phase = 'entering' | 'open' | 'leaving';

const HUD_GAP = 60;
const MAX_ZOOM = 2.5;

const itemKey = (photo: ViewerPhoto) => photo.id;

const itemDimensions: GestureViewerItemDimensionsResolver<ViewerPhoto> = (photo) => {
  const size = mediaSize(photo);
  return size ? { width: size.width, height: size.height } : undefined;
};

function ImageChecked({
  size = 24,
  color,
  strokeWidth = 2,
  fill,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
  fill?: string;
}) {
  const { color: themeColor } = useTheme();
  const badge = Math.round(size * 0.5);
  return (
    <View style={{ width: size, height: size }}>
      <ImageGlyph
        size={size}
        color={color ?? themeColor.paper}
        strokeWidth={strokeWidth}
        fill={fill}
      />
      <View
        style={{
          position: 'absolute',
          right: -2,
          bottom: -2,
          width: badge + 4,
          height: badge + 4,
          borderRadius: (badge + 4) / 2,
          backgroundColor: themeColor.surface,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Check size={badge} color={color ?? themeColor.paper} strokeWidth={strokeWidth + 0.6} />
      </View>
    </View>
  );
}

export function PhotoViewer({
  photos,
  initialIndex,
  origin,
  onClose,
  onCloseStart,
  reveal: outerReveal,
  onIndex,
  onLoadMore,
  olderAt = 'start',
  renderInfo,
  author,
  authorAvatarUrl,
  onDelete,
  selected,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const background = theme.name === 'dark' ? photo.viewer : theme.color.surface;
  const panel = theme.name === 'dark' ? photo.viewer : theme.color.ink;
  const viewPhotos = photos;
  const start = Math.max(0, Math.min(initialIndex, viewPhotos.length - 1));
  // Библиотека держит листание сама: индекс открытия не должен меняться, когда
  // экран присылает новый onIndex со своим прямоугольником плитки.
  const opening = useRef(start).current;
  const openingPhoto = viewPhotos[opening];
  const cover = openingPhoto?.source ?? null;
  const viewerId = useId();
  const controller = useGestureViewerController(viewerId);
  const viewerState = useGestureViewerState(viewerId);
  const liveIndex =
    viewerState.totalCount > 0 && viewPhotos.length > 0
      ? Math.min(viewerState.currentIndex, viewPhotos.length - 1)
      : opening;
  const index = Math.max(0, liveIndex);
  const currentPhoto = viewPhotos[index];
  const current = currentPhoto?.source ?? null;
  const [hdIndex, setHdIndex] = useState(-1);
  const [details, setDetails] = useState<Record<string, string>>({});
  const [originals, setOriginals] = useState<Record<string, string>>({});
  const [originalProgress, setOriginalProgress] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [info, setInfo] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speedMode, setSpeedMode] = useState(false);
  const [activeVideo, setActiveVideo] = useState<ActiveVideo | null>(null);
  const dragY = useSharedValue(0);
  const lift = useSharedValue(0);
  const { width, height } = useWindowDimensions();
  const stripRef = useAnimatedRef<ScrollViewInstance>();
  const stripX = useSharedValue(opening * STRIP_PITCH);
  const stripActive = useSharedValue(0);
  const layout = viewerLayout(width, height, insets);
  // Сколько миниатюр ленты помещается вокруг текущей с каждой стороны.
  const stripSpan = Math.max(1, Math.ceil(layout.stripWidth / (2 * STRIP_PITCH)));
  const hudBelow = layout.hudTop + insets.top + 56;
  const currentBox = boxFor(currentPhoto ? mediaSize(currentPhoto) : null, width, height);
  const startTop = (height - currentBox.height) / 2;
  const photoBottom = startTop + currentBox.height;
  const grows = Boolean(origin && cover);
  const canInfo = Boolean(renderInfo);
  const [phase, setPhase] = useState<Phase>(grows ? 'entering' : 'open');
  const [chrome, setChrome] = useState(true);
  const ownReveal = useSharedValue(1);
  const reveal = outerReveal ?? ownReveal;
  const progress = useSharedValue(grows ? 0 : 1);
  // Верх просмотрщика живёт вместе с лентой: появляется на последней трети раскрытия,
  // гаснет сразу по началу закрытия — а не по мере движения пальца.
  const barFade = useSharedValue(1);
  const flight = useSharedValue(0);
  const fromY = useSharedValue(0);
  const fromSX = useSharedValue(1);
  const fromSY = useSharedValue(1);
  const menuAnim = useSharedValue(0);
  const selectAnim = useSharedValue(selected === undefined ? 0 : 1);
  const originalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaving = useRef(false);
  const zoomedRef = useRef(false);
  const shownId = useRef(viewPhotos[start]?.id ?? null);
  const indexRef = useRef(index);
  indexRef.current = index;
  const photosRef = useRef(viewPhotos);
  photosRef.current = viewPhotos;
  const lastReported = useRef(opening);
  const stripDragging = useRef(false);
  const stripSynced = useRef(false);

  const onZoom = useCallback(({ scale }: { scale: number }) => {
    const next = scale > 1.01;
    if (next === zoomedRef.current) return;
    zoomedRef.current = next;
    setZoomed(next);
  }, []);
  useGestureViewerEvent(viewerId, 'zoomChange', onZoom);

  useEffect(() => {
    setStatusBarHidden(!chrome || info || zoomed, 'fade');
  }, [chrome, info, zoomed]);

  useEffect(() => {
    menuAnim.value = withTiming(menuOpen ? 1 : 0, { duration: 180 });
  }, [menuAnim, menuOpen]);

  useEffect(() => {
    selectAnim.value = withTiming(selected === undefined ? 0 : 1, { duration: 180 });
    if (selected !== undefined) setMenuOpen(false);
  }, [selectAnim, selected]);

  useEffect(() => {
    setMenuOpen(false);
    setOriginalProgress(null);
    if (originalTimer.current) clearTimeout(originalTimer.current);
    return () => {
      if (originalTimer.current) clearTimeout(originalTimer.current);
    };
  }, [currentPhoto?.id]);

  useEffect(() => {
    setSpeedMode(false);
  }, [currentPhoto?.id]);

  useEffect(() => {
    reveal.value = withTiming(0, { duration: 220 });
    return () => {
      reveal.value = 1;
    };
  }, [reveal]);

  // Старшие кадры приходят в начало списка: держим на экране тот же снимок,
  // а не его прежний номер.
  useLayoutEffect(() => {
    const id = shownId.current;
    if (id === null) {
      shownId.current = viewPhotos[indexRef.current]?.id ?? null;
      return;
    }
    const at = viewPhotos.findIndex((photo) => photo.id === id);
    if (at < 0) {
      shownId.current = viewPhotos[indexRef.current]?.id ?? null;
      return;
    }
    if (at !== indexRef.current) controller.goToIndex(at, { animated: false });
  }, [controller, viewPhotos]);

  useEffect(() => {
    const photo = photosRef.current[index];
    if (photo) shownId.current = photo.id;
  }, [index]);

  useEffect(() => {
    if (index === lastReported.current) return;
    lastReported.current = index;
    onIndex?.(index);
  }, [index, onIndex]);

  useEffect(() => {
    if (!stripSynced.current) {
      stripSynced.current = true;
      return;
    }
    if (stripDragging.current) return;
    stripRef.current?.scrollTo({ x: index * STRIP_PITCH, y: 0, animated: true });
  }, [index]);

  useEffect(() => {
    if (info) return;
    setChrome(true);
  }, [currentPhoto?.id, info]);

  const loadMore = useRef(onLoadMore);
  useEffect(() => {
    loadMore.current = onLoadMore;
  });
  useEffect(() => {
    const near = olderAt === 'start' ? index <= 2 : index >= viewPhotos.length - 3;
    if (near) loadMore.current?.();
  }, [index, olderAt, viewPhotos.length]);

  useEffect(() => {
    const photo = viewPhotos[index];
    const timer = setTimeout(() => {
      if (leaving.current) return;
      setHdIndex(index);
      if (!photo || photo.video || !photo.projectId || originals[photo.id]) return;
      const item = itemById(photo.projectId, photo.id);
      if (!item) return;
      const cached = cachedVariant(item, 'detail');
      if (cached) {
        if (!originals[photo.id]) setDetails((was) => ({ ...was, [photo.id]: cached }));
        return;
      }
      void keepVariant(item, 'detail', DOWNLOAD_PRIORITY.focused).then((local) => {
        // Поздний ответ не должен перерисовывать экран во время закрытия.
        if (leaving.current) return;
        if (local && !originals[photo.id]) setDetails((was) => ({ ...was, [photo.id]: local }));
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [index, originals, viewPhotos]);

  // Соседние кадры готовим заранее: свайп в сторону и полоса миниатюр вокруг текущей.
  useEffect(() => {
    for (let offset = -stripSpan; offset <= stripSpan; offset += 1) {
      if (offset === 0) continue;
      const photo = viewPhotos[index + offset];
      if (!photo?.projectId || photo.cloud) continue;
      const item = itemById(photo.projectId, photo.id);
      if (!item) continue;
      const variant = photo.video ? 'playback' : 'detail';
      if (cachedVariant(item, variant)) continue;
      void keepVariant(item, variant, DOWNLOAD_PRIORITY.neighbor);
    }
  }, [index, stripSpan, viewPhotos]);

  useEffect(() => () => setStatusBarHidden(false, 'fade'), []);

  useEffect(() => {
    if (!grows) return;
    const frame = requestAnimationFrame(() => {
      progress.value = withTiming(
        1,
        { duration: 300, easing: Easing.out(Easing.cubic) },
        (done) => {
          if (done) scheduleOnRN(setPhase, 'open');
        },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [grows, progress]);

  const targetLeft = origin?.x ?? 0;
  const targetTop = origin?.y ?? 0;
  const enter = targetFor(openingPhoto, width, height);
  const exit = targetFor(currentPhoto, width, height);

  const leave = useCallback(() => {
    leaving.current = true;
    barFade.value = withTiming(0, { duration: 150 });
    reveal.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
    onCloseStart?.();
    if (!origin || phase === 'leaving') {
      onClose();
      return;
    }
    const dy = dragY.value;
    fromY.value = dy;
    const shrink = 1 - Math.min(Math.abs(dy) / 2000, 0.15);
    fromSX.value = shrink;
    fromSY.value = shrink;
    flight.value = 0;
    setPhase('leaving');
    flight.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) }, (done) => {
      if (done) scheduleOnRN(onClose);
    });
  }, [barFade, dragY, flight, fromSX, fromSY, fromY, onClose, onCloseStart, origin, phase, reveal]);

  const { openInfo, closeInfo, dismiss } = verticalGestures({
    height,
    info,
    canInfo,
    zoomed,
    lift,
    dragY,
    hudFade: barFade,
    onInfo: setInfo,
    onDismiss: leave,
    reveal,
  });
  const vertical = Gesture.Race(openInfo, closeInfo, dismiss);

  const scrub = useCallback(
    (next: number) => {
      controller.goToIndex(next, { animated: false });
    },
    [controller],
  );

  const handleScrolling = useCallback((value: boolean) => {
    stripDragging.current = value;
    setScrolling(value);
  }, []);

  const handleTap = useCallback(
    (event: { item: ViewerPhoto; x: number; y: number }) => {
      if (event.item.video && activeVideo) {
        const insideX = event.x > width * 0.4 && event.x < width * 0.6;
        const insideY = event.y > height * 0.4 && event.y < height * 0.6;
        if (insideX && insideY) {
          activeVideo.toggle();
          return;
        }
      }
      setChrome((shown) => !shown);
    },
    [activeVideo, height, width],
  );

  const renderItem = (
    photo: ViewerPhoto,
    at: number,
    { isActive, setItemDimensions }: GestureViewerRenderItemInfo,
  ) => {
    const onDimensions = (w: number, h: number) => setItemDimensions({ width: w, height: h });
    if (photo.video) {
      return (
        <VideoPage
          key={photo.id}
          photo={photo}
          width={width}
          height={height}
          muted={muted}
          speed={speedMode ? 2 : 1}
          active={isActive}
          zoomed={zoomed}
          onSpeedChange={setSpeedMode}
          onActiveVideo={setActiveVideo}
          onDimensions={mediaSize(photo) ? undefined : onDimensions}
        />
      );
    }
    return (
      <PhotoPage
        key={photo.id}
        source={photo.source}
        hd={at === hdIndex ? (photo.original ?? details[photo.id] ?? null) : null}
        group={photo.projectId}
        cloud={photo.cloud}
        onDimensions={onDimensions}
      />
    );
  };

  const backdrop = useAnimatedStyle(() => {
    const drag = 1 - Math.min(Math.abs(dragY.value) / 300, 1);
    return { opacity: Math.min(progress.value, drag) * (1 - flight.value) };
  });
  const coverScale = Math.max(1, (height * 0.4) / Math.max(currentBox.height, 1));
  const coverY = -height * 0.3;
  const viewerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: coverY * lift.value + dragY.value },
      {
        scale:
          (1 + (coverScale - 1) * lift.value) * (1 - Math.min(Math.abs(dragY.value) / 2000, 0.15)),
      },
    ],
  }));
  const infoStyle = useAnimatedStyle(() => ({
    top: photoBottom + (height * 0.4 - photoBottom) * lift.value,
    opacity: Math.min(1, lift.value * 12),
  }));
  const infoContentStyle = useAnimatedStyle(() => ({
    opacity: lift.value,
  }));
  const authorStyle = useAnimatedStyle(() => ({
    top: photoBottom + (height * 0.4 - photoBottom) * lift.value - 44,
    opacity: lift.value,
  }));
  const barStyle = useAnimatedStyle(() => {
    const appear = Math.max(0, Math.min(1, (progress.value - 0.6) / 0.4));
    return { opacity: appear * barFade.value };
  });
  const menuStyle = useAnimatedStyle(() => ({
    opacity: menuAnim.value,
    transform: [{ translateY: (1 - menuAnim.value) * -20 }],
  }));
  const selectStyle = useAnimatedStyle(() => ({
    opacity: selectAnim.value,
    transform: [{ translateX: (1 - selectAnim.value) * 20 }],
  }));
  const stripStyle = useAnimatedStyle(() => {
    const appear = Math.max(0, Math.min(1, (progress.value - 0.6) / 0.4));
    const gone = Math.min(1, Math.max(0, (lift.value - 0.2) / 0.2));
    return { opacity: appear * barFade.value * (1 - gone) };
  });
  const growth = useAnimatedStyle(() => {
    const t = progress.value;
    const sx = origin ? origin.width / enter.width : 1;
    const sy = origin ? origin.height / enter.height : 1;
    const tx = origin ? origin.x - enter.left : 0;
    const ty = origin ? origin.y - enter.top : 0;
    return {
      transformOrigin: 'top left',
      transform: [
        { translateX: tx * (1 - t) },
        { translateY: ty * (1 - t) },
        { scaleX: sx + (1 - sx) * t },
        { scaleY: sy + (1 - sy) * t },
      ],
    };
  });
  const landing = useAnimatedStyle(() => {
    const sx = fromSX.value;
    const sy = fromSY.value;
    const startX = (exit.width * (1 - sx)) / 2;
    const startY = (exit.height * (1 - sy)) / 2 + fromY.value;
    const endX = targetLeft - exit.left;
    const endY = targetTop - exit.top;
    const endSX = origin ? origin.width / exit.width : 1;
    const endSY = origin ? origin.height / exit.height : 1;
    const fly = flight.value;
    return {
      opacity: fly <= 0.9 ? 1 - fly / 0.9 : 0,
      transformOrigin: 'top left',
      transform: [
        { translateX: startX + (endX - startX) * fly },
        { translateY: startY + (endY - startY) * fly },
        { scaleX: sx + (endSX - sx) * fly },
        { scaleY: sy + (endSY - sy) * fly },
      ],
    };
  });

  const tileCover = origin ? Math.max(width / origin.width, height / origin.height) : 1;
  const squareStartLeft = origin ? (width - origin.width * tileCover) / 2 : 0;
  const squareStartTop = origin ? (height - origin.height * tileCover) / 2 : 0;
  const square = useAnimatedStyle(() => {
    const fly = flight.value;
    const scale = tileCover + (1 - tileCover) * fly;
    const left = squareStartLeft + (targetLeft - squareStartLeft) * fly;
    const top = (squareStartTop + fromY.value) * (1 - fly) + targetTop * fly;
    return {
      opacity: Math.min(1, fly / 0.9),
      transformOrigin: 'top left',
      transform: [{ translateX: left }, { translateY: top }, { scale }],
    };
  });

  const activeItem = currentPhoto?.projectId
    ? itemById(currentPhoto.projectId, currentPhoto.id)
    : undefined;
  const menuAvailable = Boolean(currentPhoto && (onDelete || activeItem));
  const cachedOriginal = activeItem ? cachedVariant(activeItem, 'original') : null;
  const originalLoaded = Boolean(currentPhoto && (originals[currentPhoto.id] ?? cachedOriginal));

  const deleteCurrent = () => {
    const photo = currentPhoto;
    if (!photo || !onDelete) return;
    setMenuOpen(false);
    confirmAction({
      confirm: t('action.delete'),
      destructive: true,
      onConfirm: () => onDelete(photo),
    });
  };

  const saveCurrent = () => {
    if (!activeItem) return;
    setMenuOpen(false);
    void saveItemToPhone(activeItem);
  };

  const toggleOriginal = () => {
    const photo = currentPhoto;
    if (!photo || !activeItem) return;
    setMenuOpen(false);
    if (originalLoaded) {
      const local = originals[photo.id] ?? cachedOriginal;
      if (!local) return;
      if (originalTimer.current) clearTimeout(originalTimer.current);
      originalTimer.current = setTimeout(() => {
        setDetails((was) => ({ ...was, [photo.id]: local }));
        setHdIndex(index);
      }, 600);
      return;
    }
    setOriginalProgress(0);
    void keepVariant(
      activeItem,
      'original',
      DOWNLOAD_PRIORITY.focused,
      ({ bytesWritten, totalBytes }) => {
        setOriginalProgress(totalBytes > 0 ? Math.min(1, bytesWritten / totalBytes) : 0.1);
      },
    ).then((local) => {
      setOriginalProgress(null);
      if (!local) return;
      setOriginals((was) => ({ ...was, [photo.id]: local }));
      if (originalTimer.current) clearTimeout(originalTimer.current);
      originalTimer.current = setTimeout(() => {
        setDetails((was) => ({ ...was, [photo.id]: local }));
        setHdIndex(index);
      }, 600);
    });
  };

  const busy = phase !== 'open';

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: background }, backdrop]} />
      <GestureDetector gesture={vertical}>
        <Animated.View
          style={[StyleSheet.absoluteFill, busy ? styles.off : null, viewerStyle]}
          pointerEvents={busy ? 'none' : 'auto'}
        >
          <GestureViewer
            id={viewerId}
            data={viewPhotos as ViewerPhoto[]}
            initialIndex={opening}
            width={width}
            height={height}
            renderItem={renderItem}
            getItemKey={itemKey}
            getItemDimensions={itemDimensions}
            maxZoomScale={MAX_ZOOM}
            enablePinchZoom={!info}
            enableDoubleTapZoom={!info}
            dismiss={{ enabled: false }}
            backdropStyle={styles.transparent}
            onSingleTap={handleTap}
          />
        </Animated.View>
      </GestureDetector>
      {phase === 'open' && currentPhoto?.video && activeVideo && chrome && !zoomed && !scrolling ? (
        <VideoControls
          player={activeVideo.player}
          uri={activeVideo.uri}
          playing={activeVideo.playing}
          muted={muted}
          onToggle={activeVideo.toggle}
          onMutedChange={setMuted}
          width={width}
          controlsWidth={layout.controlsWidth}
          bottom={layout.controlsBottom}
          style={barStyle}
        />
      ) : null}
      <Animated.View
        style={[styles.info, { backgroundColor: panel }, infoStyle]}
        pointerEvents={info ? 'auto' : 'none'}
      >
        <Animated.View style={[styles.fill, infoContentStyle]}>
          <PhotoInfo lift={lift} onDismiss={() => setInfo(false)}>
            {renderInfo?.(index)}
          </PhotoInfo>
        </Animated.View>
      </Animated.View>
      {author && !currentPhoto?.video && !zoomed ? (
        <Animated.View style={[styles.author, authorStyle]} pointerEvents="none">
          <Avatar name={author} size={34} uri={authorAvatarUrl} />
        </Animated.View>
      ) : null}
      {phase === 'entering' && cover ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.flight,
            { left: enter.left, top: enter.top, width: enter.width, height: enter.height },
            growth,
          ]}
        >
          <Image
            source={cover}
            group={openingPhoto?.projectId}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
          />
        </Animated.View>
      ) : null}
      {phase === 'leaving' && current ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.flight,
            { left: exit.left, top: exit.top, width: exit.width, height: exit.height },
            landing,
          ]}
        >
          <Image
            source={current}
            group={currentPhoto?.projectId}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
          />
        </Animated.View>
      ) : null}
      {phase === 'leaving' && current && origin ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.square, { width: origin.width, height: origin.height }, square]}
        >
          <Image
            source={current}
            group={currentPhoto?.projectId}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
        </Animated.View>
      ) : null}
      {chrome && !zoomed && viewPhotos.length > 1 ? (
        <Animated.View
          pointerEvents={info || phase !== 'open' ? 'none' : 'auto'}
          style={[
            styles.strip,
            {
              bottom: layout.stripHitBottom,
            },
            stripStyle,
          ]}
        >
          <PhotoStrip
            photos={viewPhotos}
            index={index}
            layout={layout}
            scroller={stripRef}
            active={stripActive}
            scrollX={stripX}
            onScrolling={handleScrolling}
            onSettle={scrub}
          />
        </Animated.View>
      ) : null}
      {speedMode && currentPhoto?.video ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.bar,
            styles.hud,
            styles.speedBar,
            { top: hudBelow, paddingTop: insets.top, paddingHorizontal: layout.hudSide },
          ]}
        >
          <View
            style={[
              styles.hudBox,
              { backgroundColor: theme.color.surface, borderColor: theme.color.line },
            ]}
          >
            <Text role="row">2×</Text>
          </View>
        </View>
      ) : null}
      {chrome && !zoomed && !info ? (
        <Animated.View
          pointerEvents={phase === 'open' ? 'box-none' : 'none'}
          style={[StyleSheet.absoluteFill, barStyle]}
        >
          <View
            pointerEvents="box-none"
            style={[
              styles.bar,
              styles.hud,
              { top: layout.hudTop, paddingTop: insets.top, paddingHorizontal: layout.hudSide },
            ]}
          >
            <BackButton label={t('action.back')} size={44} onPress={leave} />
            <View
              style={[styles.hudWords, { maxWidth: width - layout.hudSide * 2 - 88 - HUD_GAP * 2 }]}
            >
              {currentPhoto?.capturedAt ? (
                <View
                  style={[
                    styles.hudBox,
                    {
                      backgroundColor: theme.color.surface,
                      borderColor: theme.color.line,
                    },
                  ]}
                >
                  <Text role="row" numberOfLines={1}>
                    {fullDay(currentPhoto.capturedAt)}
                  </Text>
                  <Text role="meta" numberOfLines={1}>
                    {time(currentPhoto.capturedAt)}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.hudRight}>
              {selected !== undefined && onSelect ? (
                <Animated.View style={selectStyle}>
                  <IconButton
                    icon={Check}
                    label={t('project.select')}
                    tone="surface"
                    size={44}
                    on={selected}
                    onPress={onSelect}
                  />
                </Animated.View>
              ) : menuAvailable ? (
                <IconButton
                  icon={Ellipsis}
                  label={t('action.more')}
                  tone="surface"
                  size={44}
                  on={menuOpen}
                  onPress={() => setMenuOpen((was) => !was)}
                />
              ) : (
                <View style={styles.hudSide} />
              )}
            </View>
          </View>
          {menuOpen && currentPhoto && selected === undefined ? (
            <Animated.View
              pointerEvents="box-none"
              style={[styles.menu, { top: hudBelow, right: layout.hudSide }, menuStyle]}
            >
              {onDelete ? (
                <IconButton
                  icon={Trash2}
                  label={t('action.delete')}
                  tone="surface"
                  size={44}
                  onPress={deleteCurrent}
                />
              ) : null}
              {activeItem ? (
                <IconButton
                  icon={Download}
                  label={t('action.save')}
                  tone="surface"
                  size={44}
                  onPress={saveCurrent}
                />
              ) : null}
              {activeItem ? (
                originalProgress === null ? (
                  <IconButton
                    icon={originalLoaded ? ImageChecked : ImageDown}
                    label={t('action.original')}
                    tone="surface"
                    size={44}
                    onPress={toggleOriginal}
                  />
                ) : (
                  <View style={[styles.progressRound, { backgroundColor: theme.color.surface }]}>
                    <View style={[styles.progressTrack, { backgroundColor: theme.color.line }]}>
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: 28 * Math.max(0.05, originalProgress),
                            backgroundColor: theme.color.accent,
                          },
                        ]}
                      />
                    </View>
                  </View>
                )
              ) : null}
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  off: {
    opacity: 0,
  },
  transparent: {
    backgroundColor: 'transparent',
  },
  flight: {
    position: 'absolute',
  },
  info: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
  },
  fill: {
    flex: 1,
  },
  author: {
    position: 'absolute',
    left: space.s4,
    zIndex: 3,
  },
  strip: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  hud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.s4,
    minHeight: 44,
  },
  speedBar: {
    justifyContent: 'center',
  },
  hudWords: {
    alignItems: 'center',
    gap: 2,
  },
  hudBox: {
    maxWidth: '100%',
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: space.s3,
    borderWidth: 1,
    borderRadius: radius.pill,
    gap: 1,
  },
  hudSide: {
    width: 44,
  },
  hudRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  menu: {
    position: 'absolute',
    alignItems: 'flex-end',
    gap: space.s2,
    zIndex: 6,
  },
  progressRound: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    width: 28,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
  },
  square: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
    borderRadius: radius.tile,
  },
});
