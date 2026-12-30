import { setStatusBarHidden } from 'expo-status-bar';
import { Check, Download, Ellipsis, ImageDown, Trash2 } from 'lucide-react-native';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  GestureViewer,
  type GestureViewerItemDimensionsResolver,
  type GestureViewerRenderItemInfo,
  useGestureViewerController,
  useGestureViewerEvent,
  useGestureViewerState,
} from 'react-native-gesture-image-viewer';
import { KeyboardController } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedReaction,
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
  setVideoMuted,
  variantKey,
} from '@/functionality';
import { confirmAction } from '@/ui/confirm';
import { fullDay, time } from '@/ui/format';
import { useDownloadState, useSaveState, useVideoMuted } from '@/ui/hooks';
import { useImmersive } from '@/ui/immersive';
import { BackButton, IconButton } from '@/ui/kit/controls/button';
import { Avatar } from '@/ui/kit/primitives/avatar';
import { Text } from '@/ui/kit/primitives/text';
import { useViewerRotation } from '@/ui/orientation';
import { photo, radius, space, useTheme } from '@/ui/theme';
import { ActionProgress } from './action-status';
import { PhotoInfo } from './info/photo-info';
import type { Rect } from './photo-grid';
import { PhotoStrip, STRIP_PITCH } from './photo-strip';
import { boxFor, mediaSize } from './viewer/geometry';
import { verticalGestures } from './viewer/gestures';
import { viewerLayout } from './viewer/layout';
import { usePagerStrip } from './viewer/page-position';
import { PhotoLayers } from './viewer/photo-layers';
import { PhotoPage } from './viewer/photo-page';
import { type ViewerScene, ViewerSceneContext } from './viewer/scene';
import { sourceKeyOf, tileSizeOf } from './viewer/tile-metrics';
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

const MAX_ZOOM = 2.5;

const TIMING = {
  flight: 190,
  dim: 170,
  handoff: 65,
  hud: 160,
  qualityAt: 0.9,
  sizeWait: 90,
  closeBar: 110,
  closeDim: 160,
  closeHud: 100,
  reveal: 150,
  closeFlight: 160,
} as const;

const itemKey = (photo: ViewerPhoto) => photo.id;

const itemDimensions: GestureViewerItemDimensionsResolver<ViewerPhoto> = (photo) => {
  const size = mediaSize(photo);
  return size ? { width: size.width, height: size.height } : undefined;
};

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
  useImmersive();
  useViewerRotation();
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
  const cover = openingPhoto?.preview ?? openingPhoto?.source ?? null;
  const openingSize = openingPhoto ? mediaSize(openingPhoto) : null;
  const tileSize = cover ? tileSizeOf(sourceKeyOf(cover)) : null;
  const knownNatural = openingPhoto?.video ? (openingSize ?? tileSize) : (tileSize ?? openingSize);
  const viewerId = useId();
  const controller = useGestureViewerController(viewerId);
  const viewerState = useGestureViewerState(viewerId);
  const liveIndex =
    viewerState.totalCount > 0 && viewPhotos.length > 0
      ? Math.min(viewerState.currentIndex, viewPhotos.length - 1)
      : opening;
  const index = Math.max(0, liveIndex);
  const currentPhoto = viewPhotos[index];
  const activeItem = currentPhoto?.projectId
    ? itemById(currentPhoto.projectId, currentPhoto.id)
    : undefined;
  const originalDownload = useDownloadState(activeItem ? variantKey(activeItem, 'original') : null);
  const saveState = useSaveState(activeItem?.id);
  const currentOriginal = activeItem ? cachedVariant(activeItem, 'original') : null;
  const [hdIndex, setHdIndex] = useState(-1);
  const [details, setDetails] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [info, setInfo] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const muted = useVideoMuted();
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
  const [flightDims, setFlightDims] = useState<{ width: number; height: number } | null>(null);
  const [flightFallback, setFlightFallback] = useState(false);
  const [flightDone, setFlightDone] = useState(!grows);
  const [infoMounted, setInfoMounted] = useState(false);
  const [qualityOn, setQualityOn] = useState(!grows);
  const renderContainer = usePagerStrip({
    opening,
    stripRef,
    stripX,
    stripActive,
    ready: flightDone,
  });
  const natural = knownNatural ?? flightDims;
  const hasNatural = natural !== null;
  const flightReady = !grows || hasNatural || flightFallback;
  const viewerMounted = phase !== 'entering';
  const [chrome, setChrome] = useState(true);
  const ownReveal = useSharedValue(1);
  const reveal = outerReveal ?? ownReveal;
  const progress = useSharedValue(grows ? 0 : 1);
  const dim = useSharedValue(grows ? 0 : 1);
  const handoff = useSharedValue(1);
  const ui = useSharedValue(grows ? 0 : 1);
  const qualitySent = useSharedValue(!grows);
  const infoMountSent = useSharedValue(false);
  // Верх просмотрщика живёт вместе с лентой: появляется на последней трети раскрытия,
  // гаснет сразу по началу закрытия — а не по мере движения пальца.
  const barFade = useSharedValue(1);
  const flight = useSharedValue(0);
  const fromY = useSharedValue(0);
  const fromSX = useSharedValue(1);
  const fromSY = useSharedValue(1);
  const menuAnim = useSharedValue(0);
  const selectAnim = useSharedValue(selected === undefined ? 0 : 1);
  const leaving = useRef(false);
  const zoomedRef = useRef(false);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const shownId = useRef(viewPhotos[start]?.id ?? null);
  const indexRef = useRef(index);
  indexRef.current = index;
  const photosRef = useRef(viewPhotos);
  photosRef.current = viewPhotos;
  const lastReported = useRef(opening);
  const sizes = useRef(new Map<string, { width: number; height: number }>());
  const flightDimsRef = useRef(false);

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
    if (!photo || photo.video || !photo.projectId) return;
    const item = itemById(photo.projectId, photo.id);
    if (!item) return;
    const cached = cachedVariant(item, 'original') ?? cachedVariant(item, 'detail');
    if (cached) {
      setDetails((was) => (was[photo.id] ? was : { ...was, [photo.id]: cached }));
      return;
    }
    let live = true;
    void keepVariant(item, 'detail', DOWNLOAD_PRIORITY.focused).then((local) => {
      // Поздний ответ не должен перерисовывать экран во время закрытия.
      if (!live || leaving.current || !local) return;
      setDetails((was) => (was[photo.id] ? was : { ...was, [photo.id]: local }));
    });
    return () => {
      live = false;
    };
  }, [index, viewPhotos]);

  useEffect(() => {
    if (!currentPhoto || currentPhoto.video || !currentOriginal) return;
    const id = currentPhoto.id;
    if (details[id] === currentOriginal) return;
    setDetails((was) => (was[id] === currentOriginal ? was : { ...was, [id]: currentOriginal }));
  }, [currentOriginal, currentPhoto, details]);

  useEffect(() => {
    if (!qualityOn) return;
    setHdIndex(index);
  }, [index, qualityOn]);

  // Соседние кадры готовим заранее: свайп в сторону и полоса миниатюр вокруг текущей.
  useEffect(() => {
    if (phase !== 'open' || !flightDone) return;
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
  }, [flightDone, index, phase, stripSpan, viewPhotos]);

  useEffect(() => () => setStatusBarHidden(false, 'fade'), []);

  useEffect(() => {
    if (!grows || hasNatural || flightFallback) return;
    const timer = setTimeout(() => setFlightFallback(true), TIMING.sizeWait);
    return () => clearTimeout(timer);
  }, [flightFallback, grows, hasNatural]);

  useAnimatedReaction(
    () => lift.value,
    (value) => {
      if (value > 0 && !infoMountSent.value) {
        infoMountSent.value = true;
        scheduleOnRN(setInfoMounted, true);
      }
    },
  );

  const showQuality = useCallback(() => {
    setQualityOn(true);
    setHdIndex(indexRef.current);
  }, []);
  const arrive = useCallback(() => {
    setPhase('open');
  }, []);
  const finishHandoff = useCallback(() => {
    setFlightDone(true);
  }, []);
  // Качество начинаем проявлять чуть раньше прилёта, чтобы к моменту остановки
  // полноразмерный кадр уже проступил и в летящем слое, и под ним.
  useAnimatedReaction(
    () => progress.value,
    (value) => {
      if (!qualitySent.value && value >= TIMING.qualityAt) {
        qualitySent.value = true;
        scheduleOnRN(showQuality);
      }
    },
  );

  useEffect(() => {
    if (!flightDone || !grows) return;
    ui.value = withTiming(1, { duration: TIMING.hud, easing: Easing.out(Easing.quad) });
  }, [flightDone, grows, ui]);

  // Стартуем до первой отрисовки и кривой с ненулевой начальной скоростью: кадр
  // трогается сразу на отпускании, без паузы на разгон.
  useLayoutEffect(() => {
    if (!grows || !flightReady) return;
    progress.value = withTiming(
      1,
      { duration: TIMING.flight, easing: Easing.out(Easing.quad) },
      (done) => {
        if (done) scheduleOnRN(arrive);
      },
    );
    dim.value = withTiming(1, { duration: TIMING.dim, easing: Easing.out(Easing.quad) });
  }, [arrive, dim, flightReady, grows, progress]);

  useEffect(() => {
    if (phase !== 'open' || !grows || flightDone) return;
    handoff.value = withTiming(
      0,
      { duration: TIMING.handoff, easing: Easing.out(Easing.quad) },
      (done) => {
        if (done) scheduleOnRN(finishHandoff);
      },
    );
  }, [finishHandoff, flightDone, grows, handoff, phase]);

  const openingId = openingPhoto?.id ?? null;
  const openingHd = openingPhoto?.video
    ? null
    : (openingPhoto?.original ?? (openingId ? details[openingId] : null) ?? null);

  const enterNatural = natural;
  const enterBox = boxFor(enterNatural, width, height);
  const enter = {
    left: (width - enterBox.width) / 2,
    top: (height - enterBox.height) / 2,
    width: enterBox.width,
    height: enterBox.height,
  };
  const exitNatural = currentPhoto
    ? (sizes.current.get(currentPhoto.id) ?? mediaSize(currentPhoto))
    : null;
  const exitBox = boxFor(exitNatural, width, height);
  const exit = {
    left: (width - exitBox.width) / 2,
    top: (height - exitBox.height) / 2,
    width: exitBox.width,
    height: exitBox.height,
  };

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    barFade.value = withTiming(0, { duration: TIMING.closeBar });
    dim.value = withTiming(0, { duration: TIMING.closeDim, easing: Easing.out(Easing.quad) });
    ui.value = withTiming(0, { duration: TIMING.closeHud, easing: Easing.in(Easing.quad) });
    reveal.value = withTiming(1, { duration: TIMING.reveal, easing: Easing.out(Easing.cubic) });
    onCloseStart?.();
    if (!origin) {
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
    flight.value = withTiming(
      1,
      { duration: TIMING.closeFlight, easing: Easing.out(Easing.quad) },
      (done) => {
        if (done) scheduleOnRN(onClose);
      },
    );
  }, [
    barFade,
    dim,
    dragY,
    flight,
    fromSX,
    fromSY,
    fromY,
    onClose,
    onCloseStart,
    origin,
    reveal,
    ui,
  ]);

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

  const pick = useCallback(
    (next: number) => {
      controller.goToIndex(next, { animated: true });
    },
    [controller],
  );

  const handleScrolling = useCallback((value: boolean) => {
    setScrolling(value);
  }, []);

  const activeVideoRef = useRef(activeVideo);
  activeVideoRef.current = activeVideo;
  const handleTap = useCallback(
    (event: { item: ViewerPhoto; x: number; y: number }) => {
      if (menuOpenRef.current) {
        setMenuOpen(false);
        return;
      }
      if (event.item.video && activeVideoRef.current) {
        const insideX = event.x > width * 0.4 && event.x < width * 0.6;
        const insideY = event.y > height * 0.4 && event.y < height * 0.6;
        if (insideX && insideY) {
          activeVideoRef.current.toggle();
          return;
        }
      }
      setChrome((shown) => !shown);
    },
    [height, width],
  );

  const renderItem = useCallback(
    (
      photo: ViewerPhoto,
      at: number,
      { isActive, setItemDimensions }: GestureViewerRenderItemInfo,
    ) => {
      const onDimensions = (w: number, h: number) => {
        sizes.current.set(photo.id, { width: w, height: h });
        setItemDimensions({ width: w, height: h });
      };
      if (photo.video) {
        return (
          <VideoPage
            key={photo.id}
            photo={photo}
            width={width}
            height={height}
            isActive={isActive}
            onSpeedChange={setSpeedMode}
            onActiveVideo={setActiveVideo}
            onDimensions={mediaSize(photo) ? undefined : onDimensions}
          />
        );
      }
      return (
        <PhotoPage
          key={photo.id}
          photoId={photo.id}
          at={at}
          active={isActive}
          original={photo.original}
          preview={photo.preview ?? photo.source}
          source={photo.source}
          group={photo.projectId}
          cloud={photo.cloud}
          onDimensions={onDimensions}
        />
      );
    },
    [height, width],
  );

  const pager = useMemo(
    () =>
      viewerMounted ? (
        <GestureViewer
          id={viewerId}
          data={viewPhotos as ViewerPhoto[]}
          initialIndex={opening}
          width={width}
          height={height}
          renderItem={renderItem}
          renderContainer={renderContainer}
          getItemKey={itemKey}
          getItemDimensions={itemDimensions}
          maxZoomScale={MAX_ZOOM}
          enablePinchZoom={!info}
          enableDoubleTapZoom={!info}
          dismiss={{ enabled: false }}
          backdropStyle={styles.transparent}
          onSingleTap={handleTap}
        />
      ) : null,
    [
      viewerId,
      viewPhotos,
      opening,
      width,
      height,
      renderItem,
      renderContainer,
      info,
      handleTap,
      viewerMounted,
    ],
  );

  const scene = useMemo<ViewerScene>(
    () => ({
      details,
      hdIndex,
      qualityOn,
      videoActive: phase === 'open' && flightDone,
      muted,
      speedMode,
      zoomed,
    }),
    [details, flightDone, hdIndex, muted, phase, qualityOn, speedMode, zoomed],
  );

  const backdrop = useAnimatedStyle(() => {
    const drag = 1 - Math.min(Math.abs(dragY.value) / 300, 1);
    return { opacity: Math.min(dim.value, drag) };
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
  const barStyle = useAnimatedStyle(() => ({ opacity: ui.value * barFade.value }));
  const menuStyle = useAnimatedStyle(() => ({
    opacity: menuAnim.value,
    transform: [{ translateY: (1 - menuAnim.value) * -20 }],
  }));
  const selectStyle = useAnimatedStyle(() => ({
    opacity: selectAnim.value,
    transform: [{ translateX: (1 - selectAnim.value) * 20 }],
  }));
  const stripStyle = useAnimatedStyle(() => {
    const gone = Math.min(1, Math.max(0, (lift.value - 0.2) / 0.2));
    return { opacity: ui.value * barFade.value * (1 - gone) };
  });
  const flightStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const left0 = origin?.x ?? enter.left;
    const top0 = origin?.y ?? enter.top;
    const width0 = origin?.width ?? enter.width;
    const height0 = origin?.height ?? enter.height;
    return {
      left: left0 + (enter.left - left0) * t,
      top: top0 + (enter.top - top0) * t,
      width: width0 + (enter.width - width0) * t,
      height: height0 + (enter.height - height0) * t,
      borderRadius: radius.tile * (1 - t),
    };
  });
  const handoffStyle = useAnimatedStyle(() => ({ opacity: handoff.value }));
  const closingStyle = useAnimatedStyle(() => {
    const fly = flight.value;
    const sx = fromSX.value;
    const sy = fromSY.value;
    const startLeft = exit.left + (exit.width * (1 - sx)) / 2;
    const startTop = exit.top + (exit.height * (1 - sy)) / 2 + fromY.value;
    const startWidth = exit.width * sx;
    const startHeight = exit.height * sy;
    const endLeft = origin?.x ?? exit.left;
    const endTop = origin?.y ?? exit.top;
    const endWidth = origin?.width ?? exit.width;
    const endHeight = origin?.height ?? exit.height;
    return {
      left: startLeft + (endLeft - startLeft) * fly,
      top: startTop + (endTop - startTop) * fly,
      width: startWidth + (endWidth - startWidth) * fly,
      height: startHeight + (endHeight - startHeight) * fly,
      borderRadius: radius.tile * fly,
    };
  });

  const menuAvailable = Boolean(currentPhoto && (onDelete || activeItem));
  const originalLoaded = Boolean(currentOriginal);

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
    void saveItemToPhone(activeItem).then((saved) => {
      if (saved) setMenuOpen(false);
      else Alert.alert(t('action.save'), t('common.saveFailed'));
    });
  };

  const toggleOriginal = () => {
    const photo = currentPhoto;
    if (!photo || !activeItem) return;
    if (originalLoaded) {
      if (currentOriginal) {
        setDetails((was) => ({ ...was, [photo.id]: currentOriginal }));
        setHdIndex(index);
      }
      setMenuOpen(false);
      return;
    }
    void keepVariant(activeItem, 'original', DOWNLOAD_PRIORITY.focused).then((local) => {
      if (local) setMenuOpen(false);
      else Alert.alert(t('action.original'), t('media.downloadFailed'));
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
          <ViewerSceneContext.Provider value={scene}>{pager}</ViewerSceneContext.Provider>
        </Animated.View>
      </GestureDetector>
      {phase === 'open' && currentPhoto?.video && activeVideo && chrome && !zoomed && !scrolling ? (
        <VideoControls
          player={activeVideo.player}
          uri={activeVideo.uri}
          playing={activeVideo.playing}
          muted={muted}
          duration={currentPhoto?.duration ?? activeItem?.media.meta.duration ?? null}
          onToggle={activeVideo.toggle}
          onMutedChange={setVideoMuted}
          width={width}
          controlsWidth={layout.controlsWidth}
          bottom={layout.controlsBottom}
          style={barStyle}
        />
      ) : null}
      {infoMounted ? (
        <Animated.View
          style={[styles.info, { backgroundColor: panel }, infoStyle]}
          pointerEvents={info ? 'auto' : 'none'}
        >
          <Animated.View style={[styles.fill, infoContentStyle]}>
            <PhotoInfo
              lift={lift}
              onDismiss={() => {
                void KeyboardController.dismiss();
                setInfo(false);
              }}
            >
              {renderInfo?.(index)}
            </PhotoInfo>
          </Animated.View>
        </Animated.View>
      ) : null}
      {flightDone && author && !currentPhoto?.video && !zoomed ? (
        <Animated.View style={[styles.author, authorStyle]} pointerEvents="none">
          <Avatar name={author} size={34} uri={authorAvatarUrl} />
        </Animated.View>
      ) : null}
      {cover && !flightDone && (phase === 'entering' || phase === 'open') ? (
        <Animated.View pointerEvents="none" style={[styles.flight, flightStyle, handoffStyle]}>
          <PhotoLayers
            preview={openingPhoto?.preview}
            source={openingPhoto?.source}
            hd={openingHd}
            group={openingPhoto?.projectId}
            fit="cover"
            quality={qualityOn}
            onDimensions={(w, h) => {
              if (openingId) sizes.current.set(openingId, { width: w, height: h });
              if (knownNatural || flightFallback || flightDimsRef.current) return;
              flightDimsRef.current = true;
              setFlightDims({ width: w, height: h });
            }}
          />
        </Animated.View>
      ) : null}
      {phase === 'leaving' && currentPhoto && origin ? (
        <Animated.View pointerEvents="none" style={[styles.flight, closingStyle]}>
          <PhotoLayers
            preview={currentPhoto.preview}
            source={currentPhoto.source}
            hd={
              currentPhoto.video
                ? null
                : (currentPhoto.original ?? details[currentPhoto.id] ?? null)
            }
            group={currentPhoto.projectId}
            fit="cover"
            instant
          />
        </Animated.View>
      ) : null}
      {flightDone && chrome && !zoomed && viewPhotos.length > 1 ? (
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
            onPick={pick}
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
            { top: hudBelow, paddingHorizontal: layout.hudSide },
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
      {flightDone && chrome && !zoomed && !info ? (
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
              style={[
                styles.hudWords,
                { maxWidth: width - layout.hudSide * 2 - 88 - space.s2 * 2 },
              ]}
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
              {currentPhoto &&
              (currentPhoto.derive === 'queued' ||
                currentPhoto.derive === 'running' ||
                currentPhoto.derive === 'failed') ? (
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor: theme.color.surface,
                      borderColor:
                        currentPhoto.derive === 'failed' ? theme.color.danger : theme.color.line,
                    },
                  ]}
                >
                  <Text
                    role="meta"
                    numberOfLines={1}
                    tone={currentPhoto.derive === 'failed' ? 'danger' : undefined}
                  >
                    {currentPhoto.derive === 'failed'
                      ? t('media.processingFailed')
                      : t('media.processing')}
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
                    tone={selected ? 'surface' : 'outline'}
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
                saveState?.phase === 'downloading' || saveState?.phase === 'saving' ? (
                  <ActionProgress
                    progress={
                      saveState.phase === 'saving' || originalDownload?.phase === 'queued'
                        ? null
                        : (originalDownload?.progress ?? 0)
                    }
                    label={t(saveState.phase === 'saving' ? 'media.saving' : 'media.downloading')}
                  />
                ) : (
                  <IconButton
                    icon={saveState?.phase === 'done' ? Check : Download}
                    label={saveState?.phase === 'done' ? t('media.saved') : t('action.save')}
                    tone="surface"
                    size={44}
                    on={saveState?.phase === 'done' ? true : undefined}
                    onPress={saveCurrent}
                  />
                )
              ) : null}
              {activeItem ? (
                originalDownload?.phase === 'queued' ||
                originalDownload?.phase === 'downloading' ? (
                  <ActionProgress
                    progress={
                      originalDownload.phase === 'queued' ? null : originalDownload.progress
                    }
                    label={t('media.downloading')}
                  />
                ) : (
                  <IconButton
                    icon={originalLoaded ? Check : ImageDown}
                    label={originalLoaded ? t('media.originalLoaded') : t('action.original')}
                    tone="surface"
                    size={44}
                    on={originalLoaded ? true : undefined}
                    onPress={toggleOriginal}
                  />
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
    overflow: 'hidden',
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
  statusPill: {
    minHeight: 28,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: space.s3,
    borderWidth: 1,
    borderRadius: radius.pill,
  },
  menu: {
    position: 'absolute',
    alignItems: 'flex-end',
    gap: space.s2,
    zIndex: 6,
  },
});
