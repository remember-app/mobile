import { VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type AnimatedStyle,
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';

import {
  cachedVariant,
  DOWNLOAD_PRIORITY,
  itemById,
  keepVariant,
  playbackLink,
} from '@/functionality';
import { Image } from '@/ui/kit/primitives/image';

import { boxFor, mediaSize } from './geometry';
import { verticalGestures } from './gestures';
import type { ViewerLayout } from './layout';
import { viewerStyles } from './styles';
import type { Box, ViewerPhoto } from './types';
import { useSpeedHold, useVideoPlayback, VideoControls, VideoLoading } from './video-controls';
import { useZoom } from './zoom';

export function VideoFrame({
  photo,
  width,
  height,
  layout,
  dragY,
  lift,
  hudFade,
  hudStyle,
  info,
  canInfo,
  onInfo,
  onDismiss,
  reveal,
  onTap,
  onZoomed,
  active,
  visible,
  muted,
  onMutedChange,
  speed,
  onSpeedChange,
}: {
  photo: ViewerPhoto;
  width: number;
  height: number;
  layout: ViewerLayout;
  dragY: SharedValue<number>;
  lift: SharedValue<number>;
  hudFade: SharedValue<number>;
  hudStyle: AnimatedStyle<ViewStyle>;
  info: boolean;
  canInfo: boolean;
  onInfo: (value: boolean) => void;
  onDismiss: () => void;
  reveal: SharedValue<number>;
  onTap: () => void;
  onZoomed: (value: boolean) => void;
  active: boolean;
  visible: boolean;
  muted: boolean;
  onMutedChange: (value: boolean) => void;
  speed: number;
  onSpeedChange: (value: boolean) => void;
}) {
  const [uri, setUri] = useState<string | null>(photo.playbackUrl ?? null);
  const retried = useRef(false);
  const videoBox = boxFor(mediaSize(photo), width, height);
  const poster = photo.thumb ?? photo.source;
  const { zoomed, pinch, move, zoomStyle } = useZoom({ width, height, info, onZoomed });

  useEffect(() => {
    retried.current = false;
    if (!active || !photo.projectId) return;
    const known = photo.playbackUrl;
    // Локальный файл (своя свежая загрузка) не требует ссылки с сервера.
    if (known && !/^https?:\/\//i.test(known)) {
      setUri(known);
      return;
    }
    const item = itemById(photo.projectId, photo.id);
    if (item) {
      const cached = cachedVariant(item, 'playback');
      if (cached) {
        setUri(cached);
        return;
      }
      void keepVariant(item, 'playback', DOWNLOAD_PRIORITY.focused);
    }
    let live = true;
    void playbackLink(photo.projectId, photo.id).then((fresh) => {
      if (live && fresh) setUri(fresh);
    });
    return () => {
      live = false;
    };
  }, [active, photo.id, photo.projectId, photo.playbackUrl]);

  const reload = useCallback(() => {
    if (retried.current || !photo.projectId) return;
    retried.current = true;
    void playbackLink(photo.projectId, photo.id, true).then((fresh) => {
      if (fresh) setUri(fresh);
    });
  }, [photo.id, photo.projectId]);

  const { openInfo, closeInfo, dismiss } = verticalGestures({
    height,
    info,
    canInfo,
    zoomed,
    lift,
    dragY,
    hudFade,
    onInfo,
    onDismiss,
    reveal,
  });

  const speedPress = useSpeedHold({
    width,
    enabled: active && !zoomed,
    onSpeedChange,
  });

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: dragY.value },
      { scale: 1 - Math.min(Math.abs(dragY.value) / 2000, 0.15) },
    ],
  }));

  return (
    <GestureDetector
      gesture={Gesture.Simultaneous(
        pinch,
        Gesture.Race(move, openInfo, closeInfo, dismiss),
        speedPress,
      )}
    >
      <Animated.View style={[viewerStyles.page, style]}>
        {poster ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.poster]}>
            <Animated.View style={[videoBox, zoomStyle]}>
              <Image
                source={poster}
                group={photo.projectId}
                style={StyleSheet.absoluteFill}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            </Animated.View>
          </View>
        ) : null}
        {active && uri ? (
          <Video
            uri={uri}
            box={videoBox}
            width={width}
            layout={layout}
            onTap={onTap}
            visible={visible}
            hudStyle={hudStyle}
            muted={muted}
            onMutedChange={onMutedChange}
            speed={speed}
            zoomStyle={zoomStyle}
            onFailed={reload}
          />
        ) : !poster ? (
          <View style={videoBox} />
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

function Video({
  uri,
  box,
  width,
  layout,
  onTap,
  visible,
  hudStyle,
  muted,
  onMutedChange,
  speed,
  zoomStyle,
  onFailed,
}: {
  uri: string;
  box: Box;
  width: number;
  layout: ViewerLayout;
  onTap: () => void;
  visible: boolean;
  hudStyle: AnimatedStyle<ViewStyle>;
  muted: boolean;
  onMutedChange: (value: boolean) => void;
  speed: number;
  zoomStyle: AnimatedStyle<ViewStyle>;
  onFailed: () => void;
}) {
  const { player, playing, loading, toggle } = useVideoPlayback({
    uri,
    muted,
    speed,
    onFailed,
  });

  return (
    <View style={styles.fill}>
      <View style={styles.centre}>
        <View style={box}>
          <Animated.View style={[StyleSheet.absoluteFill, zoomStyle]}>
            <VideoView
              player={player}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              nativeControls={false}
            />
          </Animated.View>
          <Pressable style={StyleSheet.absoluteFill} onPress={onTap} />
          <Pressable style={styles.center} onPress={toggle} />
          {loading ? <VideoLoading /> : null}
        </View>
      </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  poster: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    position: 'absolute',
    left: '40%',
    right: '40%',
    top: '40%',
    bottom: '40%',
  },
  fill: {
    flex: 1,
    alignSelf: 'stretch',
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
