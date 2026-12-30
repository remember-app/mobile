import { readSecret, writeSecret } from '@/integrations/secure';
import type { ProjectId } from '@/types/id';

export type DuplicateChoice = 'keep' | 'skip';

const KEY = 'duplicate-choice';

let choices: Record<string, DuplicateChoice> | null = null;

function parse(raw: string | null): Record<string, DuplicateChoice> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, DuplicateChoice> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === 'keep' || value === 'skip') result[id] = value;
    }
    return result;
  } catch {
    return {};
  }
}

/** Поднимает запомненные ответы на вопрос о дублях до начала загрузок. */
export async function hydrateDuplicateChoices(): Promise<void> {
  const saved = parse(await readSecret(KEY).catch(() => null));
  choices = { ...saved, ...(choices ?? {}) };
}

export function duplicateChoiceOf(projectId: ProjectId | null): DuplicateChoice | null {
  if (projectId === null || choices === null) return null;
  return choices[projectId] ?? null;
}

export function rememberDuplicateChoice(projectId: ProjectId, choice: DuplicateChoice): void {
  const next = { ...(choices ?? {}), [projectId]: choice };
  choices = next;
  void writeSecret(KEY, JSON.stringify(next)).catch((error) => {
    console.warn('duplicate choice could not be saved:', error);
  });
}
