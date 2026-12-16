import { Alert } from 'react-native';

import { shareProjectConsumables } from '@/functionality';
import type { ProjectId } from '@/types/id';
import { size } from '@/ui/format';
import { i18n } from '@/ui/i18n';

// Пара процентов сверху, чтобы не упереться в недобор из-за округлений.
const MARGIN = 1.05;

/** Предлагает поделиться хранилищем ровно на недостающее место плюс запас. */
export function offerStorage(
  projectId: ProjectId,
  missingBytes: number,
  after?: (sharedBytes: number) => void,
  declined?: () => void,
): void {
  const amount = Math.max(1, Math.ceil(missingBytes * MARGIN));
  Alert.alert(
    i18n.t('storageOffer.title'),
    i18n.t('storageOffer.message', { amount: size(amount) }),
    [
      { text: i18n.t('action.cancel'), style: 'cancel', onPress: () => declined?.() },
      {
        text: i18n.t('action.share'),
        onPress: () => {
          void shareProjectConsumables(projectId, { storage: amount })
            .then(() => after?.(amount))
            .catch(() => {
              Alert.alert(i18n.t('storageOffer.failed'));
              declined?.();
            });
        },
      },
    ],
  );
}
