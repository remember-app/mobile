import { onSignOut } from '@/functionality/auth/session';
import type { ProjectId } from '@/types/id';

const prompts = new Set<ProjectId>();
const listeners = new Set<() => void>();

const emit = (): void => {
  for (const listener of listeners) listener();
};

export const contributionPromptOf = (projectId: ProjectId): boolean => prompts.has(projectId);

export const subscribeContribution = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Напоминание ответить, будет ли ещё материал: живёт в верхней плашке до ответа. */
export function promptContribution(projectId: ProjectId): void {
  if (prompts.has(projectId)) return;
  prompts.add(projectId);
  emit();
}

export function clearContributionPrompt(projectId: ProjectId): void {
  if (!prompts.delete(projectId)) return;
  emit();
}

onSignOut(() => {
  prompts.clear();
  emit();
});
