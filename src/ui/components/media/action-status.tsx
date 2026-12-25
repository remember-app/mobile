import { Check, Image as ImageGlyph } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { CircularProgress } from '@/ui/kit/display/circular-progress';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { useTheme } from '@/ui/theme';

/** Круглая кнопка состояния: кольцо с ходом загрузки вместо иконки действия. */
export function ActionProgress({
  progress,
  label,
  size = 44,
}: {
  progress: number | null;
  label: string;
  size?: number;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[
        styles.round,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.color.surface,
          borderColor: theme.color.line,
        },
      ]}
    >
      {progress === null ? (
        <CircularSpinner size={Math.round(size * 0.42)} />
      ) : (
        <CircularProgress
          value={progress}
          size={Math.round(size * 0.72)}
          stroke={3}
          color={theme.color.accent}
          track={theme.color.line}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  round: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});

export function ImageChecked({
  size = 24,
  color,
  strokeWidth = 2,
  fill,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
  fill?: string;
}) {
  const { color: themeColor } = useTheme();
  const badge = Math.round(size * 0.5);
  return (
    <View style={{ width: size, height: size }}>
      <ImageGlyph
        size={size}
        color={color ?? themeColor.paper}
        strokeWidth={strokeWidth}
        fill={fill}
      />
      <View
        style={{
          position: 'absolute',
          right: -2,
          bottom: -2,
          width: badge + 4,
          height: badge + 4,
          borderRadius: (badge + 4) / 2,
          backgroundColor: themeColor.surface,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Check size={badge} color={color ?? themeColor.paper} strokeWidth={strokeWidth + 0.6} />
      </View>
    </View>
  );
}
