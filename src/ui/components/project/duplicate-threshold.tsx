import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

import { Text } from '@/ui/kit/primitives/text';
import { space, useTheme } from '@/ui/theme';

const HEIGHT = 168;
const WIDTH = 32;
const THUMB = 18;
const MIN = 0;
const MAX = 24;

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
  const setFromY = (y: number) => {
    const ratio = Math.min(1, Math.max(0, y / HEIGHT));
    onChange(Math.round(MAX - ratio * (MAX - MIN)));
  };
  const pan = Gesture.Pan()
    .onBegin((event) => {
      scheduleOnRN(setFromY, event.y);
    })
    .onUpdate((event) => {
      scheduleOnRN(setFromY, event.y);
    });
  const fill = ((value - MIN) / (MAX - MIN)) * HEIGHT;
  return (
    <View style={[styles.wrap, { bottom }]}>
      <Text role="figureSm">{value}</Text>
      <GestureDetector gesture={pan}>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={t('project.duplicateThreshold')}
          accessibilityValue={{ min: MIN, max: MAX, now: value }}
          style={[styles.area, { height: HEIGHT }]}
        >
          <View style={[styles.rail, { backgroundColor: color.line }]} />
          <View
            style={[styles.fill, { height: Math.max(2, fill), backgroundColor: color.accent }]}
          />
          <View
            style={[
              styles.thumb,
              {
                bottom: Math.min(HEIGHT - THUMB, Math.max(0, fill - THUMB / 2)),
                backgroundColor: color.onFill,
                borderColor: color.accent,
              },
            ]}
          />
        </View>
      </GestureDetector>
      <Text role="metaSm" tone="muted">
        {t('project.duplicateThreshold')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: space.s4,
    alignItems: 'center',
    gap: space.s1,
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
    width: 4,
    borderRadius: 2,
  },
  fill: {
    position: 'absolute',
    bottom: 0,
    width: 4,
    borderRadius: 2,
  },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 2,
  },
});
