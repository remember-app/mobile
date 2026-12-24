import { refreshSession, requireToken } from '@/functionality/auth/session';
import { buyStorage as apiBuyStorage } from '@/integrations/api';

export async function buyStorage(storage: number): Promise<{ storage: number; cost: number }> {
  const result = await apiBuyStorage(requireToken(), storage);
  await refreshSession(true);
  return result.purchase;
}
