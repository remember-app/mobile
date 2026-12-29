import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { type SharedValue, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { KeyboardScroll } from '@/ui/kit/chrome/keyboard-scroll';
import { photo, space, themed } from '@/ui/theme';

import { clamp } from '../viewer/geometry';

export function PhotoInfo({
  children,
  lift,
  onDismiss,
}: {
  children?: ReactNode;
  lift: SharedValue<number>;
  onDismiss: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const keyboard = useReanimatedKeyboardAnimation();
  const atTop = useSharedValue(true);
  const canClose = useSharedValue(false);
  const scroll = Gesture.Native();
  const pan = Gesture.Pan()
    .activeOffsetY([-10000, 12])
    .failOffsetX([-24, 24])
    .onBegin(() => {
      canClose.value = atTop.value && Math.abs(keyboard.height.value) < 1;
    })
    .onUpdate((event) => {
      if (!canClose.value || event.translationY <= 0) return;
      lift.value = clamp(1 - event.translationY / 320, 0, 1);
    })
    .onEnd((event) => {
      if (!canClose.value || event.translationY <= 0) return;
      const projected = event.translationY + event.velocityY * 0.15;
      if (projected > 70) {
        lift.value = withTiming(0, { duration: 220 });
        scheduleOnRN(onDismiss);
      } else {
        lift.value = withSpring(1, { damping: 20, stiffness: 220 });
      }
    });

  return (
    <View style={styles.panel}>
      <GestureDetector gesture={Gesture.Simultaneous(scroll, pan)}>
        <KeyboardScroll
          mode="layout"
          bounces={false}
          showsVerticalScrollIndicator={false}
          onScroll={(event) => {
            atTop.value = event.nativeEvent.contentOffset.y <= 0.5;
          }}
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + space.s4 }]}
        >
          {children}
        </KeyboardScroll>
      </GestureDetector>
    </View>
  );
}

const useStyles = themed(({ color, name }) =>
  StyleSheet.create({
    panel: {
      flex: 1,
      backgroundColor: name === 'dark' ? photo.viewer : color.ink,
    },
    body: {
      paddingTop: space.s4,
      paddingHorizontal: space.s4,
    },
  }),
);
