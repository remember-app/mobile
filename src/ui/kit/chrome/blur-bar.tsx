import MaskedViewBase from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { space, useTheme } from '@/ui/theme';

const MaskedView = MaskedViewBase as unknown as ComponentType<
  ViewProps & { maskElement: ReactElement }
>;

// Хвост под системной строкой: на нём размытие сходит на нет, поэтому кромка не читается.
const FADE = space.s8 + space.s4;

type Props = {
  edge: 'top' | 'bottom';
  children?: ReactNode;
  intensity?: number;
  shade?: boolean;
  style?: StyleProp<ViewStyle>;
};

function Fade({ top, solid }: { top: boolean; solid: number }) {
  const span = 1 - solid;
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id="blurFade" x1="0" y1={top ? '0' : '1'} x2="0" y2={top ? '1' : '0'}>
          <Stop offset={0} stopColor="#ffffff" stopOpacity="1" />
          <Stop offset={solid} stopColor="#ffffff" stopOpacity="1" />
          <Stop offset={solid + span * 0.35} stopColor="#ffffff" stopOpacity="0.72" />
          <Stop offset={solid + span * 0.65} stopColor="#ffffff" stopOpacity="0.35" />
          <Stop offset={solid + span * 0.85} stopColor="#ffffff" stopOpacity="0.12" />
          <Stop offset={1} stopColor="#ffffff" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#blurFade)" />
    </Svg>
  );
}

/** Размытие только под системной строкой; содержимое бара идёт поверх без фона. */
export function BlurBar({ edge, children, intensity = 20, shade = true, style }: Props) {
  const insets = useSafeAreaInsets();
  const { color, name } = useTheme();
  const top = edge === 'top';
  const inset = top ? insets.top : insets.bottom;
  const solid = inset / (inset + FADE);

  return (
    <View
      pointerEvents="box-none"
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
        style={[
          styles.blur,
          top ? { top: 0, height: inset + FADE } : { bottom: 0, height: inset + FADE },
        ]}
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
