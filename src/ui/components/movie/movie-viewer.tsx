import { setStatusBarHidden } from 'expo-status-bar';
import { VideoView } from 'expo-video';
import { Check, Download, Ellipsis, ImageDown, Send } from 'lucide-react-native';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  BackHandler,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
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
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { saveMovieToPhone, setVideoMuted, shareMovie } from '@/functionality';
import {
  cachedUrl,
  DOWNLOAD_PRIORITY,
  keepUrl,
  urlDownloadKey,
} from '@/integrations/files/media-cache';
import type { Movie } from '@/models';
import type { ProjectId } from '@/types/id';
import { ActionProgress } from '@/ui/components/media/action-status';
import { PhotoStrip, STRIP_PITCH } from '@/ui/components/media/photo-strip';
import { viewerLayout } from '@/ui/components/media/viewer/layout';
import { usePagerStrip } from '@/ui/components/media/viewer/page-position';
import type { ViewerPhoto } from '@/ui/components/media/viewer/types';
import {
  type ActiveVideo,
  useSpeedHold,
  useVideoPlayback,
  VideoControls,
  VideoLoading,
} from '@/ui/components/media/viewer/video-controls';
import { useDownloadState, useMovies, useSaveState, useVideoMuted } from '@/ui/hooks';
import { useImmersive } from '@/ui/immersive';
import { BackButton, IconButton } from '@/ui/kit/controls/button';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { useViewerRotation } from '@/ui/orientation';
import { photo, radius, space, useTheme } from '@/ui/theme';

const MAX_ZOOM = 2.5;

const movieKey = (movie: Movie) => movie.id;

const movieDimensions: GestureViewerItemDimensionsResolver<Movie> = (movie) => {
  const { width, height } = movie.video ?? {};
  return width && height ? { width, height } : undefined;
};

export function MovieViewer({
  projectId,
  movieId,
  onClose,
}: {
  projectId: ProjectId;
  movieId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  useImmersive();
  useViewerRotation();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const movies = useMovies(projectId);
  const found = movies.items.findIndex((entry) => entry.id === movieId);
  const opening = useRef(Math.max(0, found)).current;
  const viewerId = useId();
  const controller = useGestureViewerController(viewerId);
  const viewerState = useGestureViewerState(viewerId);
  const liveIndex =
    viewerState.totalCount > 0 && movies.items.length > 0
      ? Math.min(viewerState.currentIndex, movies.items.length - 1)
      : opening;
  const index = Math.max(0, liveIndex);
  const stripRef = useAnimatedRef<ScrollViewInstance>();
  const stripX = useSharedValue(opening * STRIP_PITCH);
  const stripActive = useSharedValue(0);
  const renderContainer = usePagerStrip({ opening, stripRef, stripX, stripActive });
  const barFade = useSharedValue(1);
  const appear = useSharedValue(0);
  const menuAnim = useSharedValue(0);
  const [chrome, setChrome] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const muted = useVideoMuted();
  const [speedMode, setSpeedMode] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [activeVideo, setActiveVideo] = useState<ActiveVideo | null>(null);
  const zoomedRef = useRef(false);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const current = movies.items[index];
  const originalKey = urlDownloadKey(current?.videoUrl, projectId, 'misc');
  const previewKey = urlDownloadKey(current?.previewUrl, projectId, 'misc');
  const originalDownload = useDownloadState(originalKey);
  const previewDownload = useDownloadState(previewKey);
  const saveState = useSaveState(current?.id);
  const originalLoaded = Boolean(current?.videoUrl && cachedUrl(current.videoUrl, projectId));

  const onZoom = useCallback(({ scale }: { scale: number }) => {
    const next = scale > 1.01;
    if (next === zoomedRef.current) return;
    zoomedRef.current = next;
    setZoomed(next);
  }, []);
  useGestureViewerEvent(viewerId, 'zoomChange', onZoom);

  useEffect(() => {
    appear.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
  }, [appear]);

  useEffect(() => {
    menuAnim.value = withTiming(menuOpen ? 1 : 0, { duration: 180 });
  }, [menuAnim, menuOpen]);

  useEffect(() => {
    setStatusBarHidden(!chrome || zoomed, 'fade');
  }, [chrome, zoomed]);

  useEffect(() => () => setStatusBarHidden(false, 'fade'), []);

  useEffect(() => {
    setSpeedMode(false);
  }, [index]);

  useEffect(() => {
    setMenuOpen(false);
  }, [index]);

  const leave = useCallback(() => {
    barFade.value = withTiming(0, { duration: 150 });
    appear.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) scheduleOnRN(onClose);
    });
  }, [appear, barFade, onClose]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => subscription.remove();
  }, [leave]);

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

  const handleTap = useCallback(
    (event: { x: number; y: number }) => {
      if (menuOpenRef.current) {
        setMenuOpen(false);
        return;
      }
      if (activeVideo) {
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

  const shareCurrent = () => {
    if (!current) return;
    if (!current.previewUrl) {
      Alert.alert(t('action.share'), t('media.processing'));
      return;
    }
    setSharing(true);
    void shareMovie(current).then((result) => {
      setSharing(false);
      if (result.outcome === 'shared') {
        setMenuOpen(false);
        return;
      }
      Alert.alert(
        t('action.share'),
        t(result.outcome === 'processing' ? 'media.processing' : 'media.shareFailed'),
      );
    });
  };

  const saveCurrent = () => {
    if (!current) return;
    void saveMovieToPhone(current).then((saved) => {
      if (saved) setMenuOpen(false);
      else Alert.alert(t('montage.movie.download'), t('common.saveFailed'));
    });
  };

  const loadOriginal = () => {
    if (!current?.videoUrl) return;
    if (originalLoaded) {
      setMenuOpen(false);
      return;
    }
    void keepUrl(current.videoUrl, projectId, 'misc', DOWNLOAD_PRIORITY.focused).then((local) => {
      if (local) setMenuOpen(false);
      else Alert.alert(t('montage.movie.original'), t('media.downloadFailed'));
    });
  };

  const backdrop = useAnimatedStyle(() => ({ opacity: appear.value }));
  const content = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [{ scale: 0.94 + 0.06 * appear.value }],
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: barFade.value }));
  const stripStyle = useAnimatedStyle(() => ({ opacity: barFade.value }));
  const menuStyle = useAnimatedStyle(() => ({
    opacity: menuAnim.value,
    transform: [{ translateY: (1 - menuAnim.value) * -20 }],
  }));

  const films = useMemo<ViewerPhoto[]>(
    () =>
      movies.items.map((movie) => ({
        id: movie.id,
        projectId,
        source: movie.posterUrl,
        thumb: movie.posterUrl,
        video: true,
      })),
    [movies.items, projectId],
  );

  // Соседние ролики качаем в фоне, чтобы свайп в сторону не ждал сеть.
  useEffect(() => {
    for (const offset of [-1, 1]) {
      const movie = movies.items[index + offset];
      const remote = movie ? (movie.previewUrl ?? movie.videoUrl) : null;
      if (!movie || !remote || cachedUrl(remote, projectId)) continue;
      void keepUrl(remote, projectId, 'misc', DOWNLOAD_PRIORITY.neighbor);
    }
  }, [index, movies.items, projectId]);

  const renderItem = (
    movie: Movie,
    _at: number,
    { isActive, setItemDimensions }: GestureViewerRenderItemInfo,
  ) => {
    const known = Boolean(movie.video?.width && movie.video.height);
    return (
      <MoviePage
        key={movie.id}
        movie={movie}
        projectId={projectId}
        width={width}
        muted={muted}
        speed={speedMode ? 2 : 1}
        active={isActive}
        zoomed={zoomed}
        onSpeedChange={setSpeedMode}
        onActiveVideo={setActiveVideo}
        onDimensions={known ? undefined : (w, h) => setItemDimensions({ width: w, height: h })}
      />
    );
  };

  const layout = viewerLayout(width, height, insets);
  const hudBelow = layout.hudTop + insets.top + 56;
  const background = theme.name === 'dark' ? photo.viewer : theme.color.surface;

  if (!current) return null;

  return (
    <View style={styles.overlay}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: background }, backdrop]}
      />
      <Animated.View style={[StyleSheet.absoluteFill, content]}>
        <GestureViewer
          id={viewerId}
          data={movies.items}
          initialIndex={opening}
          width={width}
          height={height}
          renderItem={renderItem}
          renderContainer={renderContainer}
          getItemKey={movieKey}
          getItemDimensions={movieDimensions}
          maxZoomScale={MAX_ZOOM}
          dismiss={{ direction: 'down', threshold: 70, resistance: 1, fadeBackdrop: false }}
          backdropStyle={styles.transparent}
          onDismiss={leave}
          onSingleTap={handleTap}
        />
        {chrome && !zoomed ? (
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.bar,
              { top: layout.hudTop, paddingTop: insets.top, paddingHorizontal: layout.hudSide },
              barStyle,
            ]}
          >
            <BackButton label={t('action.back')} size={44} onPress={leave} />
            <View
              pointerEvents="none"
              style={[
                styles.titleWrap,
                { maxWidth: width - layout.hudSide * 2 - 88 - space.s3 * 2 },
              ]}
            >
              <View
                style={[
                  styles.hudBox,
                  { backgroundColor: theme.color.surface, borderColor: theme.color.line },
                ]}
              >
                <Text role="row" numberOfLines={1}>
                  {current.name || t('montage.movie.title')}
                </Text>
              </View>
            </View>
            <IconButton
              icon={Ellipsis}
              label={t('action.more')}
              tone="surface"
              size={44}
              on={menuOpen}
              onPress={() => setMenuOpen((was) => !was)}
            />
          </Animated.View>
        ) : null}
        {chrome && !zoomed && menuOpen ? (
          <Animated.View
            pointerEvents="box-none"
            style={[styles.menu, { top: hudBelow, right: layout.hudSide }, menuStyle]}
          >
            {sharing ? (
              <ActionProgress
                progress={
                  previewDownload?.phase === 'downloading'
                    ? (previewDownload.progress ?? null)
                    : null
                }
                label={t('media.preparing')}
              />
            ) : (
              <IconButton
                icon={Send}
                label={t('action.share')}
                tone="surface"
                size={44}
                onPress={shareCurrent}
              />
            )}
            {saveState?.phase === 'downloading' || saveState?.phase === 'saving' ? (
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
                label={saveState?.phase === 'done' ? t('media.saved') : t('montage.movie.download')}
                tone="surface"
                size={44}
                on={saveState?.phase === 'done' ? true : undefined}
                onPress={saveCurrent}
              />
            )}
            {originalDownload?.phase === 'queued' || originalDownload?.phase === 'downloading' ? (
              <ActionProgress
                progress={originalDownload.phase === 'queued' ? null : originalDownload.progress}
                label={t('media.downloading')}
              />
            ) : (
              <IconButton
                icon={originalLoaded ? Check : ImageDown}
                label={originalLoaded ? t('media.originalLoaded') : t('montage.movie.original')}
                tone="surface"
                size={44}
                on={originalLoaded ? true : undefined}
                onPress={loadOriginal}
              />
            )}
          </Animated.View>
        ) : null}
        {chrome && !zoomed && !scrolling && activeVideo ? (
          <VideoControls
            player={activeVideo.player}
            uri={activeVideo.uri}
            playing={activeVideo.playing}
            muted={muted}
            duration={current?.video?.durationSeconds ?? null}
            onToggle={activeVideo.toggle}
            onMutedChange={setVideoMuted}
            width={width}
            controlsWidth={layout.controlsWidth}
            bottom={layout.controlsBottom}
            style={barStyle}
          />
        ) : null}
        {speedMode && (current.previewUrl ?? current.videoUrl) ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.speedBar,
              { top: layout.hudTop + insets.top + 56, paddingHorizontal: layout.hudSide },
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
        {chrome && !zoomed && films.length > 1 ? (
          <Animated.View style={[styles.strip, { bottom: layout.stripHitBottom }, stripStyle]}>
            <PhotoStrip
              photos={films}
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
      </Animated.View>
    </View>
  );
}

function MoviePage({
  movie,
  projectId,
  width,
  muted,
  speed,
  active,
  zoomed,
  onSpeedChange,
  onActiveVideo,
  onDimensions,
}: {
  movie: Movie;
  projectId: ProjectId;
  width: number;
  muted: boolean;
  speed: number;
  active: boolean;
  zoomed: boolean;
  onSpeedChange: (value: boolean) => void;
  onActiveVideo: (video: ActiveVideo | null) => void;
  onDimensions?: (width: number, height: number) => void;
}) {
  const speedPress = useSpeedHold({ width, enabled: active && !zoomed, onSpeedChange });
  const originalKey = urlDownloadKey(movie.videoUrl, projectId, 'misc');
  const originalState = useDownloadState(originalKey);
  const originalReady = originalState?.phase === 'done';
  const original = movie.videoUrl ? cachedUrl(movie.videoUrl, projectId, 'misc') : null;
  const remote = original ?? movie.previewUrl ?? movie.videoUrl;
  const [uri, setUri] = useState<string | null>(() =>
    remote ? (cachedUrl(remote, projectId) ?? remote) : null,
  );

  useEffect(() => {
    if (!active || !remote) {
      if (!remote) setUri(null);
      return;
    }
    const local = cachedUrl(remote, projectId);
    if (local) {
      setUri(local);
      return;
    }
    setUri(remote);
    void keepUrl(remote, projectId, 'misc', DOWNLOAD_PRIORITY.focused);
  }, [active, originalReady, remote, projectId]);

  return (
    <GestureDetector gesture={speedPress}>
      <View style={StyleSheet.absoluteFill}>
        {movie.posterUrl ? (
          <Image
            source={movie.posterUrl}
            group={projectId}
            downloadPriority={active ? DOWNLOAD_PRIORITY.focused : DOWNLOAD_PRIORITY.neighbor}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="memory-disk"
            onLoad={(event) => {
              const { width: w, height: h } = event.source;
              if (w > 0 && h > 0) onDimensions?.(w, h);
            }}
          />
        ) : null}
        {active && uri ? (
          <MovieStage uri={uri} muted={muted} speed={speed} onActiveVideo={onActiveVideo} />
        ) : null}
      </View>
    </GestureDetector>
  );
}

function MovieStage({
  uri,
  muted,
  speed,
  onActiveVideo,
}: {
  uri: string;
  muted: boolean;
  speed: number;
  onActiveVideo: (video: ActiveVideo | null) => void;
}) {
  const { player, playing, loading, toggle } = useVideoPlayback({ uri, muted, speed });

  useEffect(() => {
    onActiveVideo({ player, uri, playing, toggle });
  }, [onActiveVideo, player, playing, toggle, uri]);

  useEffect(() => () => onActiveVideo(null), [onActiveVideo]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
      />
      {loading ? <VideoLoading /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 20,
    elevation: 20,
    overflow: 'hidden',
  },
  transparent: {
    backgroundColor: 'transparent',
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s2,
  },
  titleWrap: {
    flex: 1,
    alignItems: 'center',
  },
  speedBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  strip: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  menu: {
    position: 'absolute',
    alignItems: 'flex-end',
    gap: space.s2,
    zIndex: 6,
  },
  hudBox: {
    maxWidth: '100%',
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: space.s3,
    borderWidth: 1,
    borderRadius: radius.pill,
  },
});
