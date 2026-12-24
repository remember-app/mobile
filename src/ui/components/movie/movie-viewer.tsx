import { setStatusBarHidden } from 'expo-status-bar';
import { VideoView } from 'expo-video';
import { Download } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackHandler,
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type AnimatedStyle,
  Easing,
  type SharedValue,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { cachedUrl, DOWNLOAD_PRIORITY, keepUrl } from '@/integrations/files/media-cache';
import type { Movie } from '@/models';
import type { ProjectId } from '@/types/id';
import { PhotoStrip, STRIP_PITCH } from '@/ui/components/media/photo-strip';
import { verticalGestures } from '@/ui/components/media/viewer/gestures';
import { type ViewerLayout, viewerLayout } from '@/ui/components/media/viewer/layout';
import type { ViewerPhoto } from '@/ui/components/media/viewer/types';
import {
  useSpeedHold,
  useVideoPlayback,
  VideoControls,
  VideoLoading,
} from '@/ui/components/media/viewer/video-controls';
import { useMovies } from '@/ui/hooks';
import { BackButton, IconButton } from '@/ui/kit/controls/button';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { photo, radius, space, useTheme } from '@/ui/theme';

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
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const movies = useMovies(projectId);
  const found = movies.items.findIndex((entry) => entry.id === movieId);
  const start = Math.max(0, found);
  const [index, setIndex] = useState(start);
  const indexRef = useRef(start);
  const mainRef = useAnimatedRef<ScrollViewInstance>();
  const stripRef = useAnimatedRef<ScrollViewInstance>();
  const mainX = useSharedValue(start * width);
  const stripX = useSharedValue(start * STRIP_PITCH);
  const stripActive = useSharedValue(0);
  const dragY = useSharedValue(0);
  const barFade = useSharedValue(1);
  const appear = useSharedValue(0);
  const [chrome, setChrome] = useState(true);
  const [muted, setMuted] = useState(false);
  const [speedMode, setSpeedMode] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const initialOffset = useRef({ x: start * width, y: 0 }).current;
  const endScroll = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    appear.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
  }, [appear]);

  useEffect(() => {
    setStatusBarHidden(!chrome, 'fade');
  }, [chrome]);

  useEffect(() => () => setStatusBarHidden(false, 'fade'), []);

  const clearEndScroll = useCallback(() => {
    if (endScroll.current) {
      clearTimeout(endScroll.current);
      endScroll.current = null;
    }
  }, []);
  useEffect(() => () => clearEndScroll(), [clearEndScroll]);

  const update = useCallback(
    (next: number) => {
      if (next === indexRef.current) return;
      indexRef.current = next;
      dragY.value = 0;
      setSpeedMode(false);
      setIndex(next);
    },
    [dragY],
  );

  const settle = useCallback((next: number) => update(next), [update]);

  const scrub = useCallback(
    (next: number) => {
      const before = indexRef.current;
      update(next);
      if (next !== before) mainRef.current?.scrollTo({ x: next * width, y: 0, animated: false });
    },
    [mainRef, update, width],
  );

  const mainScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      mainX.value = event.contentOffset.x;
      if (stripActive.value === 0) {
        stripX.value = (event.contentOffset.x / width) * STRIP_PITCH;
        scrollTo(stripRef, stripX.value, 0, false);
      }
    },
  });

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

  const backdrop = useAnimatedStyle(() => ({
    opacity: appear.value * (1 - Math.min(Math.abs(dragY.value) / 300, 1)),
  }));
  const content = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [{ scale: 0.94 + 0.06 * appear.value }],
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: barFade.value }));
  const stripStyle = useAnimatedStyle(() => ({ opacity: barFade.value }));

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

  const layout = viewerLayout(width, height, insets);
  const background = theme.name === 'dark' ? photo.viewer : theme.color.surface;
  const current = movies.items[Math.min(index, movies.items.length - 1)];

  if (!current) return null;

  return (
    <View style={styles.overlay}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: background }, backdrop]}
      />
      <Animated.View style={[StyleSheet.absoluteFill, content]}>
        <Animated.ScrollView
          ref={mainRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={initialOffset}
          onScroll={mainScroll}
          scrollEventThrottle={16}
          onScrollBeginDrag={() => {
            clearEndScroll();
            setScrolling(true);
          }}
          onScrollEndDrag={() => {
            clearEndScroll();
            endScroll.current = setTimeout(() => setScrolling(false), 220);
          }}
          onMomentumScrollBegin={clearEndScroll}
          onMomentumScrollEnd={() => {
            clearEndScroll();
            setScrolling(false);
            settle(Math.round(mainX.value / width));
          }}
          style={StyleSheet.absoluteFill}
        >
          <View style={{ width: width * movies.items.length, height }}>
            {movies.items.map((movie, at) => (
              <View key={movie.id} style={[styles.page, { left: at * width, width, height }]}>
                {at === index && (movie.previewUrl ?? movie.videoUrl) ? (
                  <MoviePage
                    movie={movie}
                    projectId={projectId}
                    width={width}
                    height={height}
                    layout={layout}
                    dragY={dragY}
                    hudFade={barFade}
                    hudStyle={barStyle}
                    visible={chrome && !scrolling}
                    muted={muted}
                    onMutedChange={setMuted}
                    speed={speedMode ? 2 : 1}
                    onSpeedChange={setSpeedMode}
                    onTap={() => setChrome((shown) => !shown)}
                    onDismiss={leave}
                  />
                ) : movie.posterUrl ? (
                  <Image
                    source={movie.posterUrl}
                    group={projectId}
                    downloadPriority={
                      at === index
                        ? DOWNLOAD_PRIORITY.focused
                        : Math.abs(at - index) === 1
                          ? DOWNLOAD_PRIORITY.neighbor
                          : DOWNLOAD_PRIORITY.background
                    }
                    style={StyleSheet.absoluteFill}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                  />
                ) : null}
              </View>
            ))}
          </View>
        </Animated.ScrollView>
        {chrome ? (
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
              icon={Download}
              label={t('montage.movie.download')}
              tone="surface"
              size={44}
            />
          </Animated.View>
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
        {chrome && films.length > 1 ? (
          <Animated.View style={[styles.strip, { bottom: layout.stripHitBottom }, stripStyle]}>
            <PhotoStrip
              photos={films}
              index={index}
              layout={layout}
              scroller={stripRef}
              active={stripActive}
              scrollX={stripX}
              onScrolling={setScrolling}
              onSettle={scrub}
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
  height,
  layout,
  dragY,
  hudFade,
  hudStyle,
  visible,
  muted,
  onMutedChange,
  speed,
  onSpeedChange,
  onTap,
  onDismiss,
}: {
  movie: Movie;
  projectId: ProjectId;
  width: number;
  height: number;
  layout: ViewerLayout;
  dragY: SharedValue<number>;
  hudFade: SharedValue<number>;
  hudStyle: AnimatedStyle<ViewStyle>;
  visible: boolean;
  muted: boolean;
  onMutedChange: (value: boolean) => void;
  speed: number;
  onSpeedChange: (value: boolean) => void;
  onTap: () => void;
  onDismiss: () => void;
}) {
  const lift = useSharedValue(0);
  const reveal = useSharedValue(0);
  const noInfo = useCallback(() => undefined, []);
  const { dismiss } = verticalGestures({
    height,
    info: false,
    canInfo: false,
    zoomed: false,
    lift,
    dragY,
    hudFade,
    onInfo: noInfo,
    onDismiss,
    reveal,
  });
  const speedPress = useSpeedHold({ width, enabled: true, onSpeedChange });
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: dragY.value },
      { scale: 1 - Math.min(Math.abs(dragY.value) / 2000, 0.15) },
    ],
  }));
  const remote = movie.previewUrl ?? movie.videoUrl;
  const [uri, setUri] = useState<string | null>(() =>
    remote ? (cachedUrl(remote, projectId) ?? remote) : null,
  );

  useEffect(() => {
    if (!remote) {
      setUri(null);
      return;
    }
    const local = cachedUrl(remote, projectId);
    if (local) {
      setUri(local);
      return;
    }
    setUri(remote);
    void keepUrl(remote, projectId, 'misc', DOWNLOAD_PRIORITY.focused);
  }, [remote, projectId]);

  return (
    <GestureDetector gesture={Gesture.Simultaneous(dismiss, speedPress)}>
      <Animated.View style={[StyleSheet.absoluteFill, style]}>
        {movie.posterUrl ? (
          <Image
            source={movie.posterUrl}
            group={projectId}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="memory-disk"
          />
        ) : null}
        {uri ? (
          <MovieStage
            uri={uri}
            width={width}
            layout={layout}
            visible={visible}
            muted={muted}
            onMutedChange={onMutedChange}
            speed={speed}
            onTap={onTap}
            hudStyle={hudStyle}
          />
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

function MovieStage({
  uri,
  width,
  layout,
  visible,
  muted,
  onMutedChange,
  speed,
  onTap,
  hudStyle,
}: {
  uri: string;
  width: number;
  layout: ViewerLayout;
  visible: boolean;
  muted: boolean;
  onMutedChange: (value: boolean) => void;
  speed: number;
  onTap: () => void;
  hudStyle: AnimatedStyle<ViewStyle>;
}) {
  const { player, playing, loading, toggle } = useVideoPlayback({ uri, muted, speed });

  return (
    <>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
      />
      <Pressable style={StyleSheet.absoluteFill} onPress={onTap} />
      <Pressable style={styles.center} onPress={toggle} />
      {loading ? <VideoLoading /> : null}
      {visible ? (
        <VideoControls
          player={player}
          uri={uri}
          playing={playing}
          muted={muted}
          onToggle={toggle}
          onMutedChange={onMutedChange}
          width={width}
          controlsWidth={layout.controlsWidth}
          bottom={layout.controlsBottom}
          style={hudStyle}
        />
      ) : null}
    </>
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
  page: {
    position: 'absolute',
    top: 0,
  },
  center: {
    position: 'absolute',
    left: '40%',
    right: '40%',
    top: '40%',
    bottom: '40%',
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
