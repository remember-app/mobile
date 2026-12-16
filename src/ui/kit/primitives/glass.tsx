import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { useTheme } from '@/ui/theme';

/** Матовое стекло под плавающими элементами интерфейса. */
export function Glass({
  children,
  style,
  intensity = 24,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
}) {
  const { color, name, shadow } = useTheme();
  return (
    <View
      style={[
        styles.glass,
        {
          backgroundColor: color.glassFill,
          borderColor: color.glassEdge,
          boxShadow: shadow.glass,
        },
        style,
      ]}
    >
      <BlurView
        intensity={intensity}
        tint={name === 'dark' ? 'dark' : 'light'}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  glass: { borderWidth: 1, overflow: 'hidden' },
});
