import { Alert } from 'react-native';

import { shareProjectConsumables } from '@/functionality';
import { isApiError } from '@/integrations/api';
import type { ProjectId } from '@/types/id';
import { size } from '@/ui/format';
import { i18n } from '@/ui/i18n';

// Пара процентов сверху, чтобы не упереться в недобор из-за округлений.
const MARGIN = 1.05;

/** Предлагает добавить хранилище или поделиться им, когда загрузка упёрлась в лимит. */
export function offerUploadStorage(
  projectId: ProjectId,
  missingBytes: number,
  after?: (sharedBytes: number) => void,
  addStorage?: () => void,
  declined?: () => void,
): void {
  const amount = Math.max(1, Math.ceil(missingBytes * MARGIN));
  Alert.alert(
    i18n.t('storageOffer.uploadTitle'),
    i18n.t('storageOffer.uploadMessage', { amount: size(amount) }),
    [
      { text: i18n.t('storageOffer.later'), style: 'cancel', onPress: () => declined?.() },
      {
        text: i18n.t('storageOffer.add'),
        onPress: () => addStorage?.(),
      },
      {
        text: i18n.t('action.share'),
        onPress: () => {
          void shareProjectConsumables(projectId, { storage: amount })
            .then(() => after?.(amount))
            .catch((error) => {
              console.warn(`sharing ${amount} bytes with project ${projectId} failed:`, error);
              const insufficient = isApiError(error) && error.status === 409;
              setTimeout(() => {
                Alert.alert(
                  i18n.t(insufficient ? 'storageOffer.insufficient' : 'storageOffer.failed'),
                );
              }, 350);
              declined?.();
            });
        },
      },
    ],
  );
}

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
            .catch((error) => {
              console.warn(`sharing ${amount} bytes with project ${projectId} failed:`, error);
              const insufficient = isApiError(error) && error.status === 409;
              // На iOS новый алерт сразу при закрытии предыдущего может потеряться.
              setTimeout(() => {
                Alert.alert(
                  i18n.t(insufficient ? 'storageOffer.insufficient' : 'storageOffer.failed'),
                );
              }, 350);
              declined?.();
            });
        },
      },
    ],
  );
}
