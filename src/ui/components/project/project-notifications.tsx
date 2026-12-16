import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconComponent } from '@/ui/kit/primitives/icon';
import { Text } from '@/ui/kit/primitives/text';
import { height, radius, space, useTheme } from '@/ui/theme';

export type NotificationTone = 'danger' | 'accent' | 'info';

export type NotificationAction = {
  label: string;
  primary?: boolean;
  onPress: () => void;
};

export type ProjectNotification = {
  id: string;
  tone: NotificationTone;
  icon: IconComponent;
  title: string;
  text?: ReactNode;
  actions: NotificationAction[];
};

function tintOf(tone: NotificationTone, color: ReturnType<typeof useTheme>['color']): string {
  if (tone === 'danger') return color.dangerText;
  if (tone === 'accent') return color.accentText;
  return color.muted;
}

export function NotificationCard({
  notification,
  width,
  height: cardHeight,
  index,
  count,
}: {
  notification: ProjectNotification;
  width: number;
  height: number;
  index: number;
  count: number;
}) {
  const { color } = useTheme();
  const tint = tintOf(notification.tone, color);
  return (
    <View
      style={[
        styles.card,
        { width, height: cardHeight, backgroundColor: color.raiseSoft, borderColor: color.line },
      ]}
    >
      <View style={styles.head}>
        <Icon icon={notification.icon} size={18} color={tint} />
        <Text role="row" numberOfLines={1} style={styles.title}>
          {notification.title}
        </Text>
        {count > 1 ? (
          <Text role="meta" tone="muted">
            {index + 1} / {count}
          </Text>
        ) : null}
      </View>
      {notification.text ? (
        <Text role="meta" tone="muted" numberOfLines={2}>
          {notification.text}
        </Text>
      ) : (
        <View style={styles.grow} />
      )}
      <View style={styles.actions}>
        {notification.actions.map((action) => (
          <Pressable
            key={action.label}
            onPress={action.onPress}
            accessibilityRole="button"
            style={[
              styles.action,
              action.primary
                ? { backgroundColor: color.accent, borderColor: color.accent }
                : { borderColor: color.line },
            ]}
          >
            <Text role="controlSm" style={{ color: action.primary ? color.onFill : color.paper }}>
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2,
    gap: space.s1,
    justifyContent: 'space-between',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
  },
  title: {
    flex: 1,
  },
  grow: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: space.s2,
  },
  action: {
    minHeight: height.small,
    paddingHorizontal: space.s3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
