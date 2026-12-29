import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { goBack } from '@/ui/back';
import { MontageFilesScreen } from '@/ui/screens/montage/montage-files-screen';

export default function MaterialScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <MontageFilesScreen
      title={t('montage.movie.materialTitle')}
      emptyMessage={t('montage.order.noItems')}
      primary={{
        kind: 'single',
        label: t('action.back'),
        onPress: () => goBack(router),
      }}
    />
  );
}
