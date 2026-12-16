import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { space, useTheme } from '@/ui/theme';

const HEIGHT = 168;
const WIDTH = 52;
const THUMB = 22;
const MIN = 0;
const MAX = 20;

const clampY = (y: number): number => Math.min(HEIGHT, Math.max(0, y));
const thresholdAt = (y: number): number => MAX - (clampY(y) / HEIGHT) * (MAX - MIN);
const heightAt = (value: number): number => ((value - MIN) / (MAX - MIN)) * HEIGHT;

/** Вертикальный порог похожести: выше — больше кадров считается повтором. */
export function DuplicateThreshold({
  value,
  onChange,
  bottom,
}: {
  value: number;
  onChange: (value: number) => void;
  bottom: number;
}) {
  const { t } = useTranslation();
  const { color } = useTheme();
  const position = useSharedValue(heightAt(value));
  const lastStep = useRef(Math.floor(value));
  const commit = (y: number, final = false) => {
    const next = thresholdAt(y);
    const step = Math.floor(next);
    if (!final && step === lastStep.current) return;
    lastStep.current = step;
    onChange(next);
  };
  const fillStyle = useAnimatedStyle(() => ({
    height: Math.max(2, position.value),
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    bottom: Math.min(HEIGHT - THUMB, Math.max(0, position.value - THUMB / 2)),
  }));
  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((event) => {
      position.value = HEIGHT - Math.min(HEIGHT, Math.max(0, event.y));
      scheduleOnRN(commit, event.y);
    })
    .onUpdate((event) => {
      position.value = HEIGHT - Math.min(HEIGHT, Math.max(0, event.y));
      scheduleOnRN(commit, event.y);
    })
    .onEnd((event) => {
      position.value = HEIGHT - Math.min(HEIGHT, Math.max(0, event.y));
      scheduleOnRN(commit, event.y, true);
    });

  return (
    <View style={[styles.wrap, { bottom }]}>
      <GestureDetector gesture={pan}>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={t('project.duplicateThreshold')}
          accessibilityValue={{ min: MIN, max: MAX, now: Math.round(value) }}
          style={[styles.area, { height: HEIGHT }]}
        >
          <View style={[styles.rail, { backgroundColor: color.line }]} />
          <Animated.View style={[styles.fill, { backgroundColor: color.accent }, fillStyle]} />
          <Animated.View
            style={[
              styles.thumb,
              { backgroundColor: color.onFill, borderColor: color.accent },
              thumbStyle,
            ]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: space.s4,
    alignItems: 'center',
  },
  area: {
    width: WIDTH,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  rail: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 6,
    borderRadius: 3,
  },
  fill: {
    position: 'absolute',
    bottom: 0,
    width: 6,
    borderRadius: 3,
  },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 2,
  },
});
