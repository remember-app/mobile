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
