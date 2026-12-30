import { ServerOff, WifiOff } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useNetwork } from '@/ui/hooks';
import { useImmersiveActive } from '@/ui/immersive';
import { useTheme } from '@/ui/theme';

const SIZE = 34;
const EDGE = 8;
const SLIVER = 6;
const HIDDEN_X = SLIVER - SIZE;
const MID_X = HIDDEN_X + (EDGE - HIDDEN_X) * 0.35;
const SHOW_DELAY_MS = 1000;
const HIDE_DELAY_MS = 250;

/** Показывает проблему с сетью только после выдержки, чтобы короткие сбои не мелькали. */
function useProblemShown(problem: boolean): boolean {
  const [shown, setShown] = useState(false);
  const shownRef = useRef(false);

  useEffect(() => {
    if (problem === shownRef.current) return;
    if (problem) {
      const timer = setTimeout(() => {
        shownRef.current = true;
        setShown(true);
      }, SHOW_DELAY_MS);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      shownRef.current = false;
      setShown(false);
    }, HIDE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [problem]);

  return shown;
}

export function NetworkIndicator() {
  const { t } = useTranslation();
  const { color, shadow } = useTheme();
  const network = useNetwork();
  const immersive = useImmersiveActive();
  const offline = network.status === 'offline';
  const noServer = network.status === 'online' && network.server === 'unreachable';
  const shown = useProblemShown(offline || noServer);
  const x = useSharedValue(EDGE);
  const startX = useSharedValue(EDGE);

  useEffect(() => {
    if (!shown) x.value = EDGE;
  }, [shown, x]);

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .maxPointers(1)
      .hitSlop({ right: 14, top: 14, bottom: 14 })
      .onBegin(() => {
        startX.value = x.value;
      })
      .onUpdate((event) => {
        x.value = Math.min(EDGE, Math.max(HIDDEN_X, startX.value + event.translationX));
      })
      .onEnd((event) => {
        const reveal = event.velocityX > 250 || (event.velocityX >= -100 && x.value > MID_X);
        x.value = withTiming(reveal ? EDGE : HIDDEN_X, { duration: 180 });
      });
    const tap = Gesture.Tap()
      .hitSlop({ right: 14, top: 14, bottom: 14 })
      .onEnd(() => {
        x.value = withTiming(EDGE, { duration: 180 });
      });
    return Gesture.Exclusive(pan, tap);
  }, [startX, x]);

  const dotStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  if (!shown || immersive) return null;

  const label = offline ? t('network.noNetwork') : t('network.noServer');
  const Glyph = offline ? WifiOff : ServerOff;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        collapsable={false}
        style={[
          styles.dot,
          { backgroundColor: color.surface, borderColor: color.line, boxShadow: shadow.glass },
          dotStyle,
        ]}
      >
        <Glyph size={18} color={color.danger} strokeWidth={2.4} />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  dot: {
    position: 'absolute',
    left: 0,
    top: '50%',
    marginTop: -SIZE / 2,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
});
