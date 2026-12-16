import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/ui/kit/primitives/text';
import { height, radius, space, useTheme } from '@/ui/theme';

export type NotificationAction = {
  label: string;
  primary?: boolean;
  onPress: () => void;
};

export type ProjectNotification = {
  id: string;
  question: string;
  actions: NotificationAction[];
};

export function NotificationCard({
  notification,
  width,
}: {
  notification: ProjectNotification;
  width: number;
}) {
  const { color } = useTheme();
  return (
    <View style={[styles.card, { width }]}>
      <Text role="body" numberOfLines={2} style={styles.question}>
        {notification.question}
      </Text>
      <View style={styles.actions}>
        {notification.actions.map((action) => (
          <Pressable
            key={action.label}
            onPress={action.onPress}
            accessibilityRole="button"
            style={[styles.action, action.primary ? { backgroundColor: color.accent } : null]}
          >
            <Text role="controlSm" style={{ color: action.primary ? color.onFill : color.muted }}>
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
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    paddingHorizontal: space.s3,
  },
  question: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
  },
  action: {
    minHeight: height.small,
    paddingHorizontal: space.s3,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
