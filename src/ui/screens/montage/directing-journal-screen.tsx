import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ProjectId } from '@/types/id';
import { useMontages } from '@/ui/hooks';
import { BottomSheet } from '@/ui/kit/chrome/bottom-sheet';
import { Text } from '@/ui/kit/primitives/text';
import { MontageFilesScreen } from '@/ui/screens/montage/montage-files-screen';
import { space } from '@/ui/theme';

export default function DirectingJournalScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { id, montageId } = useLocalSearchParams<{ id: string; montageId: string }>();
  const projectId = id as ProjectId;
  const montages = useMontages(projectId);
  const montage = montages.items.find((entry) => entry.id === montageId);
  const text = montage?.journal.directing?.text ?? '';
  const [open, setOpen] = useState(false);

  return (
    <MontageFilesScreen
      title={t('montage.journal.material')}
      emptyMessage={t('montage.order.noItems')}
      primary={{
        kind: 'single',
        label: t('montage.journal.directingText'),
        disabled: text.length === 0,
        onPress: () => setOpen(true),
      }}
    >
      <BottomSheet visible={open} onClose={() => setOpen(false)}>
        <BottomSheetScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
          <View style={{ paddingHorizontal: space.s4 }}>
            <Text role="body">{text}</Text>
          </View>
        </BottomSheetScrollView>
      </BottomSheet>
    </MontageFilesScreen>
  );
}
