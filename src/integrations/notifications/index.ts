import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { PushPlatform } from '@/types/push';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushPayload = {
  kind?: string;
  projectId?: string;
  montageId?: string;
};

export const pushPlatform = (): PushPlatform | null =>
  Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : null;

export async function permissionGranted(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

export async function expoPushToken(): Promise<string | null> {
  try {
    const { data } = await Notifications.getExpoPushTokenAsync();
    return data;
  } catch (error) {
    console.warn('push token is unavailable:', error);
    return null;
  }
}

function payloadOfData(data: unknown): PushPayload | null {
  if (!data || typeof data !== 'object') return null;
  const values = data as Record<string, unknown>;
  return {
    ...(typeof values.kind === 'string' ? { kind: values.kind } : {}),
    ...(typeof values.projectId === 'string' ? { projectId: values.projectId } : {}),
    ...(typeof values.montageId === 'string' ? { montageId: values.montageId } : {}),
  };
}

function payloadOf(response: Notifications.NotificationResponse | null): PushPayload | null {
  return payloadOfData(response?.notification.request.content.data);
}

export function onPushOpened(listener: (payload: PushPayload) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    const payload = payloadOf(response);
    if (payload) listener(payload);
    void Notifications.clearLastNotificationResponseAsync();
  };
  Notifications.getLastNotificationResponseAsync().then(handle, () => undefined);
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}

export function onPushReceived(listener: (payload: PushPayload) => void): () => void {
  const subscription = Notifications.addNotificationReceivedListener((notification) => {
    const payload = payloadOfData(notification.request.content.data);
    if (payload) listener(payload);
  });
  return () => subscription.remove();
}
