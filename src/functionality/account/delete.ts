import { requireToken, signOut } from '@/functionality/auth/session';
import { deleteMe } from '@/integrations/api';

export async function deleteAccount(): Promise<void> {
  await deleteMe(requireToken());
  await signOut();
}
