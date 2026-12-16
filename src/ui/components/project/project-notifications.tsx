import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconComponent } from '@/ui/kit/primitives/icon';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, useTheme } from '@/ui/theme';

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

function looks(tone: NotificationTone, color: ReturnType<typeof useTheme>['color']) {
  if (tone === 'danger') {
    return {
      fill: color.dangerSoft,
      edge: color.dangerEdge,
      iconFill: color.dangerTextSoft,
      icon: color.dangerText,
      action: color.dangerFill,
      actionText: color.onFill,
    };
  }
  if (tone === 'accent') {
    return {
      fill: color.accentSoft,
      edge: color.accentEdge,
      iconFill: color.accentSoft,
      icon: color.accentText,
      action: color.accent,
      actionText: color.onFill,
    };
  }
  return {
    fill: color.raiseSoft,
    edge: color.line,
    iconFill: color.raise,
    icon: color.paper,
    action: color.raise,
    actionText: color.paper,
  };
}

export function NotificationCard({
  notification,
  width,
  height,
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
  const look = looks(notification.tone, color);
  return (
    <View
      style={[styles.card, { width, height, backgroundColor: look.fill, borderColor: look.edge }]}
    >
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: look.iconFill }]}>
          <Icon icon={notification.icon} size={16} color={look.icon} />
        </View>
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
        <Text role="meta" tone="muted" numberOfLines={2} style={styles.text}>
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
              action.primary ? { backgroundColor: look.action } : { borderColor: look.edge },
            ]}
          >
            <Text role="controlSm" style={{ color: action.primary ? look.actionText : look.icon }}>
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
  icon: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
  },
  text: {
    marginLeft: 28 + space.s2,
  },
  grow: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: space.s1,
    marginLeft: 28 + space.s2,
  },
  action: {
    minHeight: 28,
    paddingHorizontal: space.s3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
