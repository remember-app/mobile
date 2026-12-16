import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/ui/kit/primitives/text';
import { height, space, useTheme } from '@/ui/theme';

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
      <Text role="body" numberOfLines={1} style={styles.question}>
        {notification.question}
      </Text>
      <View style={styles.actions}>
        {notification.actions.map((action) => (
          <Pressable
            key={action.label}
            onPress={action.onPress}
            accessibilityRole="button"
            style={styles.action}
          >
            <Text role="controlSm" style={{ color: action.primary ? color.accent : color.muted }}>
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
    justifyContent: 'center',
    gap: space.s1,
    paddingHorizontal: space.s3,
  },
  question: {
    width: '100%',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: space.s3,
  },
  action: {
    minHeight: height.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
