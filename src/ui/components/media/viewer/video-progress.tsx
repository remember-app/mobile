import { useEventListener } from 'expo';
import type { VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from '@/ui/theme';

import { clamp } from './geometry';

const THUMB_W = 24;
const THUMB_H = 14;
const RAIL = 5;

export function VideoProgress({ player, uri }: { player: VideoPlayer; uri: string }) {
  const { color } = useTheme();
  const width = useSharedValue(0);
  const duration = useSharedValue(0);
  const buffered = useSharedValue(0);
  const shown = useSharedValue(0);
  const sliding = useRef(false);
  const wasPlaying = useRef(false);

  useEventListener(player, 'timeUpdate', ({ currentTime, bufferedPosition }) => {
    duration.value = player.duration > 0 ? player.duration : duration.value;
    if (bufferedPosition > 0) buffered.value = bufferedPosition;
    if (sliding.current) return;
    shown.value = withTiming(currentTime, { duration: 100, easing: Easing.linear });
  });

  useEffect(() => {
    shown.value = 0;
    buffered.value = 0;
    duration.value = 0;
  }, [shown, buffered, duration, uri]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (player.duration > 0) duration.value = player.duration;
      const position = player.bufferedPosition;
      if (position > 0) buffered.value = position;
    }, 250);
    return () => clearInterval(timer);
  }, [player, duration, buffered]);

  const seek = useCallback(
    (time: number) => {
      player.currentTime = time;
      buffered.value = Math.min(buffered.value, time);
    },
    [player, buffered],
  );

  const begin = useCallback(() => {
    sliding.current = true;
    wasPlaying.current = player.playing;
    if (player.playing) player.pause();
    player.scrubbingModeOptions = { scrubbingModeEnabled: true };
    player.seekTolerance = { toleranceBefore: 0.1, toleranceAfter: 0.1 };
  }, [player]);

  const end = useCallback(() => {
    sliding.current = false;
    player.scrubbingModeOptions = { scrubbingModeEnabled: false };
    player.seekTolerance = { toleranceBefore: 0, toleranceAfter: 0 };
    if (wasPlaying.current) player.play();
  }, [player]);

  const scrub = Gesture.Pan()
    .onBegin((event) => {
      scheduleOnRN(begin);
      const span = duration.value > 0 ? duration.value : 1;
      const time = clamp((event.x / Math.max(width.value, 1)) * span, 0, span);
      shown.value = time;
      scheduleOnRN(seek, time);
    })
    .onUpdate((event) => {
      const span = duration.value > 0 ? duration.value : 1;
      const time = clamp((event.x / Math.max(width.value, 1)) * span, 0, span);
      shown.value = time;
      scheduleOnRN(seek, time);
    })
    .onEnd(() => {
      scheduleOnRN(end);
    });

  const loaded = useAnimatedStyle(() => {
    const span = duration.value > 0 ? duration.value : 1;
    return { width: width.value * clamp(buffered.value / span, 0, 1) };
  });
  const fill = useAnimatedStyle(() => {
    const span = duration.value > 0 ? duration.value : 1;
    return { width: width.value * clamp(shown.value / span, 0, 1) };
  });
  const thumb = useAnimatedStyle(() => {
    const span = duration.value > 0 ? duration.value : 1;
    const offset = width.value * clamp(shown.value / span, 0, 1) - THUMB_W / 2;
    return { transform: [{ translateX: offset }] };
  });

  return (
    <GestureDetector gesture={scrub}>
      <View
        style={styles.track}
        onLayout={(event) => {
          width.value = event.nativeEvent.layout.width;
        }}
      >
        <View style={styles.rail} />
        <Animated.View style={[styles.bar, styles.loaded, loaded]} />
        <Animated.View style={[styles.bar, { backgroundColor: color.onFill }, fill]} />
        <Animated.View style={[styles.thumb, { backgroundColor: color.onFill }, thumb]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: {
    flex: 1,
    height: 32,
    justifyContent: 'center',
  },
  rail: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: RAIL,
    borderRadius: RAIL / 2,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  bar: {
    position: 'absolute',
    left: 0,
    height: RAIL,
    borderRadius: RAIL / 2,
  },
  loaded: {
    backgroundColor: 'rgba(255,255,255,0.65)',
  },
  thumb: {
    position: 'absolute',
    width: THUMB_W,
    height: THUMB_H,
    borderRadius: THUMB_H / 2,
  },
});
