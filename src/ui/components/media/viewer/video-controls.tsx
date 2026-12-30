import { useEventListener } from 'expo';
import { useVideoPlayer, type VideoPlayer } from 'expo-video';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import Animated, { type AnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { IconButton } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { photo as photoTokens, radius, space, useTheme } from '@/ui/theme';

import { VideoProgress } from './video-progress';

export type ActiveVideo = {
  player: VideoPlayer;
  uri: string;
  playing: boolean;
  toggle: () => void;
};

export function useVideoPlayback({
  uri,
  muted,
  speed = 1,
  loop = true,
  onFailed,
}: {
  uri: string;
  muted: boolean;
  speed?: number;
  loop?: boolean;
  onFailed?: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const player = useVideoPlayer(uri, (entry) => {
    entry.loop = loop;
    entry.timeUpdateEventInterval = 0.02;
  });

  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    setPlaying(isPlaying);
    if (isPlaying) setLoading(false);
  });

  useEventListener(player, 'statusChange', ({ status }) => {
    setLoading(status === 'loading' || status === 'idle');
    if (status === 'error') failed.current?.();
  });

  const source = useRef(uri);
  useEffect(() => {
    if (source.current === uri) return;
    source.current = uri;
    player.replace(uri);
    player.play();
  }, [player, uri]);

  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);

  useEffect(() => {
    player.playbackRate = speed;
  }, [speed, player]);

  useEffect(() => {
    player.play();
    return () => player.pause();
  }, [player]);

  const toggle = useCallback(() => {
    if (player.playing) player.pause();
    else player.play();
  }, [player]);

  return { player, playing, loading, toggle };
}

export function useSpeedHold({
  width,
  enabled,
  onSpeedChange,
}: {
  width: number;
  enabled: boolean;
  onSpeedChange: (value: boolean) => void;
}) {
  const start = useSharedValue({ x: 0, y: 0 });
  const moved = useSharedValue(false);
  const activated = useSharedValue(false);
  return useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(400)
        .maxDistance(10000)
        .numberOfPointers(1)
        .enabled(enabled)
        .onTouchesDown((event, manager) => {
          const touch = event.allTouches[0];
          if (!touch || (touch.x > 32 && width - touch.x > 32)) {
            manager.fail();
            return;
          }
          start.value = { x: touch.x, y: touch.y };
          moved.value = false;
        })
        .onTouchesMove((event, manager) => {
          if (activated.value) return;
          const touch = event.allTouches[0];
          if (!touch) return;
          const dx = touch.x - start.value.x;
          const dy = touch.y - start.value.y;
          if (dx * dx + dy * dy > 64) {
            moved.value = true;
            manager.fail();
          }
        })
        .onStart(() => {
          if (moved.value) return;
          activated.value = true;
          scheduleOnRN(onSpeedChange, true);
        })
        .onEnd(() => {
          activated.value = false;
          scheduleOnRN(onSpeedChange, false);
        })
        .onFinalize(() => {
          activated.value = false;
          scheduleOnRN(onSpeedChange, false);
        }),
    [enabled, width, onSpeedChange, start, moved, activated],
  );
}

// Быстрый старт (особенно с локального файла) не должен мигать крутилкой:
// показываем её, только если загрузка реально затянулась.
const LOADING_DELAY_MS = 1000;

export function VideoLoading() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  return (
    <View pointerEvents="none" style={styles.loading}>
      <View style={styles.loadingPlate}>
        <CircularSpinner size={32} stroke={3} />
      </View>
    </View>
  );
}

export function VideoControls({
  player,
  uri,
  playing,
  muted,
  duration,
  onToggle,
  onMutedChange,
  width,
  controlsWidth,
  bottom,
  style,
}: {
  player: ReturnType<typeof useVideoPlayer>;
  uri: string;
  playing: boolean;
  muted: boolean;
  duration?: number | null;
  onToggle: () => void;
  onMutedChange: (value: boolean) => void;
  width: number;
  controlsWidth: number;
  bottom: number;
  style?: AnimatedStyle<ViewStyle>;
}) {
  const { t } = useTranslation();
  const { color } = useTheme();
  return (
    <Animated.View
      style={[
        styles.controls,
        { bottom, width: controlsWidth, left: (width - controlsWidth) / 2 },
        style,
      ]}
    >
      <IconButton
        icon={playing ? Pause : Play}
        label={playing ? t('action.pause') : t('action.play')}
        tone="ghost"
        size={36}
        tint={color.onFill}
        hitX={14}
        glyph={{ size: 18, filled: true }}
        onPress={onToggle}
      />
      <VideoProgress player={player} uri={uri} duration={duration} />
      <IconButton
        icon={muted ? VolumeX : Volume2}
        label={muted ? t('action.unmute') : t('action.mute')}
        tone="ghost"
        size={36}
        tint={color.onFill}
        hitX={14}
        glyph={{ size: 18, filled: true }}
        onPress={() => onMutedChange(!muted)}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  loading: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingPlate: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: photoTokens.video,
  },
  controls: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s1,
    paddingHorizontal: space.s2,
    paddingVertical: space.s1,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderColor: 'rgba(255,255,255,0.32)',
  },
});
