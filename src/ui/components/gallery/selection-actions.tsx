import { Download, Send, Trash2 } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { ActionProgress } from '@/ui/components/media/action-status';
import { IconButton } from '@/ui/kit/controls/button';
import type { IconComponent } from '@/ui/kit/primitives/icon';
import { space } from '@/ui/theme';

type Busy = { progress: number | null; label: string };

export function SelectionActions({
  progress,
  bottom,
  onSave,
  onDelete,
  onShare,
  saving,
  sharing,
  disabled = false,
}: {
  progress: SharedValue<number>;
  bottom: number;
  onSave: () => void;
  onDelete: () => void;
  onShare: () => void;
  saving?: Busy;
  sharing?: Busy;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={[styles.actions, { bottom }]}>
      {saving ? (
        <RisingStatus progress={progress} index={2} busy={saving} />
      ) : (
        <RisingAction
          progress={progress}
          index={2}
          icon={Download}
          label={t('action.save')}
          disabled={disabled}
          onPress={onSave}
        />
      )}
      <RisingAction
        progress={progress}
        index={1}
        icon={Trash2}
        label={t('action.delete')}
        disabled={disabled}
        onPress={onDelete}
      />
      {sharing ? (
        <RisingStatus progress={progress} index={0} busy={sharing} />
      ) : (
        <RisingAction
          progress={progress}
          index={0}
          icon={Send}
          label={t('action.share')}
          disabled={disabled}
          onPress={onShare}
        />
      )}
    </View>
  );
}

function RisingAction({
  progress,
  index,
  icon,
  label,
  disabled,
  onPress,
}: {
  progress: SharedValue<number>;
  index: number;
  icon: IconComponent;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * index * (52 + space.s2) }],
  }));
  return (
    <Animated.View style={style}>
      <IconButton
        icon={icon}
        label={label}
        tone="surface"
        size={52}
        disabled={disabled}
        onPress={onPress}
      />
    </Animated.View>
  );
}

function RisingStatus({
  progress,
  index,
  busy,
}: {
  progress: SharedValue<number>;
  index: number;
  busy: Busy;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * index * (52 + space.s2) }],
  }));
  return (
    <Animated.View style={style}>
      <ActionProgress progress={busy.progress} label={busy.label} size={52} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  actions: {
    position: 'absolute',
    right: space.s4,
    alignItems: 'flex-end',
    gap: space.s2,
  },
});
