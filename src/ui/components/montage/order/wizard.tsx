import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import type { MontageLevel } from '@/models';
import { StepDots } from '@/ui/components/onboarding/steps';
import { KeyboardScroll } from '@/ui/kit/chrome/keyboard-scroll';
import { ActionBar } from '@/ui/kit/controls/action-bar';
import { Button } from '@/ui/kit/controls/button';
import { space, themed, useTheme } from '@/ui/theme';

export type Orientation = 'portrait' | 'landscape';

export type Change = (patch: Partial<Draft> | ((was: Draft) => Partial<Draft>)) => void;

export type Draft = {
  templateId: string | null;
  name: string;
  targetSeconds: number;
  orientation: Orientation;
  prompt: string;
  preferences: string[];
  includeItemIds: string[];
  requiredItemIds: string[];
  musicIds: string[];
  level: MontageLevel;
};

export const STEPS = 5;

export const Start: Draft = {
  templateId: null,
  name: '',
  targetSeconds: 30,
  orientation: 'portrait',
  prompt: '',
  preferences: [],
  includeItemIds: [],
  requiredItemIds: [],
  musicIds: [],
  level: 'low',
};

export const dimensionsOf = (orientation: Orientation) =>
  orientation === 'portrait' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };

export const orientationOf = (dimensions: { width: number; height: number }): Orientation =>
  dimensions.width >= dimensions.height ? 'landscape' : 'portrait';

export const dominantOrientation = (
  sizes: readonly ({ width: number; height: number } | null)[],
): Orientation => {
  let portrait = 0;
  let landscape = 0;
  for (const size of sizes) {
    if (!size) continue;
    if (size.height > size.width) portrait += 1;
    else if (size.width > size.height) landscape += 1;
  }
  return landscape > portrait ? 'landscape' : 'portrait';
};

export function OrderPage({
  width,
  height,
  children,
}: {
  width: number;
  height: number;
  children: ReactNode;
}) {
  return <View style={{ width, height }}>{children}</View>;
}

export function OrderScroll({
  top,
  bottom,
  children,
}: {
  top: number;
  bottom: number;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <KeyboardScroll
      contentContainerStyle={[styles.page, { paddingTop: top + space.s4, paddingBottom: bottom }]}
    >
      {children}
    </KeyboardScroll>
  );
}

export function OrderHead({ step }: { step: number }) {
  const styles = useStyles();
  return (
    <View style={styles.head}>
      <StepDots step={step} total={STEPS} />
    </View>
  );
}

export function OrderActions({
  back,
  next,
  disabled,
  label,
  chrome,
  hidden,
}: {
  back: () => void;
  next: () => void;
  disabled?: boolean;
  label?: string;
  chrome?: SharedValue<number>;
  hidden?: boolean;
}) {
  const { t } = useTranslation();
  const { color } = useTheme();
  const styles = useStyles();
  const style = useAnimatedStyle(() => ({
    opacity: 1 - (chrome?.value ?? 0),
    transform: [{ translateY: (chrome?.value ?? 0) * 96 }],
  }));
  return (
    <ActionBar>
      <Animated.View style={[styles.actions, style]} pointerEvents={hidden ? 'none' : 'auto'}>
        <Button
          label={t('action.back')}
          variant="secondary"
          onPress={back}
          style={[styles.action, { backgroundColor: color.surface }]}
        />
        <Button
          label={label ?? t('montage.order.next')}
          variant="primary"
          disabled={disabled}
          onPress={next}
          style={styles.action}
        />
      </Animated.View>
    </ActionBar>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    page: {
      paddingHorizontal: space.s5,
      gap: space.s4,
    },
    head: {
      gap: space.s3,
      paddingHorizontal: space.s4,
      paddingBottom: space.s2,
    },
    actions: {
      flexDirection: 'row',
      gap: space.s2,
    },
    action: {
      flex: 1,
    },
  }),
);
