import { Alert, type AlertButton } from 'react-native';

import { i18n } from '@/ui/i18n';

type Action = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress: () => void;
};

type Props = {
  confirm: string;
  onConfirm: () => void;
  cancel?: string;
  destructive?: boolean;
  title?: string;
  extra?: Action;
};

export function confirmAction({
  confirm,
  onConfirm,
  cancel = i18n.t('action.cancel'),
  destructive,
  title = i18n.t('confirm.title'),
  extra,
}: Props): void {
  const actions: AlertButton[] = [{ text: cancel, style: 'cancel' }];
  if (extra)
    actions.push({ text: extra.text, style: extra.style ?? 'destructive', onPress: extra.onPress });
  actions.push({
    text: confirm,
    style: destructive ? 'destructive' : 'default',
    onPress: onConfirm,
  });
  Alert.alert(title, undefined, actions);
}
