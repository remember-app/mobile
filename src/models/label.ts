import type { LabelId, ProjectId, ProjectItemId, UserId } from '@/types/id';

export type Label = {
  id: LabelId;
  projectId: ProjectId;
  ownerId: UserId;
  name: string;
  color: `#${string}`;
  itemsIds: ProjectItemId[];
};

/** Метка дублей создаётся приложением по требованию и живёт как обычная метка. */
const DUPLICATES_NAMES = new Set(['дубли', 'duplicates']);

export const DUPLICATES_LABEL_COLOR = '#FF5A5A' as const;

export const isDuplicatesLabel = (label: Pick<Label, 'name'>): boolean =>
  DUPLICATES_NAMES.has(label.name.trim().toLowerCase());
