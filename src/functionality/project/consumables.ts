import { currentToken, refreshSession } from '@/functionality/auth/session';
import { loadMembers } from '@/functionality/project/members';
import { loadProjects } from '@/functionality/project/projects';
import {
  releaseProject as apiReleaseProject,
  shareConsumables as apiShareConsumables,
  type ConsumableShare,
  type ReleaseRequest,
  type ReleaseResponse,
} from '@/integrations/api';
import type { ProjectId } from '@/types/id';

export type { ConsumableShare };

export async function shareProjectConsumables(
  projectId: ProjectId,
  share: ConsumableShare,
): Promise<void> {
  const token = currentToken();
  if (!token) throw new Error('not signed in');
  await apiShareConsumables(token, projectId, share);
  // Обновление сведений идёт следом: ответ сервера уже принят, ждать его нечего.
  void Promise.allSettled([refreshSession(true), loadProjects(true), loadMembers(projectId, true)]);
}

export async function releaseProjectConsumables(
  projectId: ProjectId,
  release: ReleaseRequest,
): Promise<ReleaseResponse> {
  const token = currentToken();
  if (!token) throw new Error('not signed in');
  const released = await apiReleaseProject(token, projectId, release);
  await Promise.allSettled([
    refreshSession(true),
    loadProjects(true),
    loadMembers(projectId, true),
  ]);
  return released;
}
