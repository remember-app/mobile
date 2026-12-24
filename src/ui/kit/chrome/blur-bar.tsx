import MaskedViewBase from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { type ComponentType, type ReactElement, type ReactNode, useState } from 'react';
import {
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { space, useTheme } from '@/ui/theme';

const MaskedView = MaskedViewBase as unknown as ComponentType<
  ViewProps & { maskElement: ReactElement }
>;

// Хвост под содержимым бара: на нём размытие сходит на нет, поэтому кромка не читается.
const TAIL = space.s7;

type Props = {
  edge: 'top' | 'bottom';
  children: ReactNode;
  intensity?: number;
  shade?: boolean;
  style?: StyleProp<ViewStyle>;
};

function Fade({ top, solid }: { top: boolean; solid: number }) {
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id="blurFade" x1="0" y1={top ? '0' : '1'} x2="0" y2={top ? '1' : '0'}>
          <Stop offset="0" stopColor="#ffffff" stopOpacity="1" />
          <Stop offset={solid} stopColor="#ffffff" stopOpacity="1" />
          <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#blurFade)" />
    </Svg>
  );
}

export function BlurBar({ edge, children, intensity = 20, shade = true, style }: Props) {
  const insets = useSafeAreaInsets();
  const { color, name } = useTheme();
  const top = edge === 'top';
  const [height, setHeight] = useState(0);
  const solid = height > 0 ? Math.max(0, height - TAIL) / (height + TAIL) : 1;

  const onLayout = (event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height);

  return (
    <View
      pointerEvents="box-none"
      onLayout={onLayout}
      style={[
        styles.layer,
        top
          ? { top: 0, paddingTop: insets.top, paddingBottom: space.s2 }
          : { bottom: 0, paddingBottom: insets.bottom, paddingTop: space.s2 },
        style,
      ]}
    >
      <MaskedView
        pointerEvents="none"
        style={[styles.blur, top ? { top: 0, bottom: -TAIL } : { bottom: 0, top: -TAIL }]}
        maskElement={<Fade top={top} solid={solid} />}
      >
        <View style={StyleSheet.absoluteFill}>
          <BlurView
            intensity={intensity}
            tint={name === 'dark' ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          {shade ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: `${color.ink}73` }]} />
          ) : null}
        </View>
      </MaskedView>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  blur: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
});
