import type { MediaId, MontageId, ProjectId, TemplateId, UserId } from '@/types/id';
import type { Language } from '@/types/language';

import type { Item } from './media';

export const MONTAGE_STAGES = ['analysis', 'preparation', 'directing', 'editing'] as const;

export type MontageStage = (typeof MONTAGE_STAGES)[number];

export type MontageStatus = 'queued' | 'processing' | 'done' | 'failed';

export type MontageSettings = {
  targetSeconds: number;
  prompt: string | null;
  dimensions: { width: number; height: number };
  musicIds: MediaId[];
};

export type MontageOrder = MontageSettings & {
  includeItemIds: string[];
  requiredItemIds: string[];
  templateId: string | null;
  name: string | null;
};

export type MontageManifest = {
  preparationConfig: MontageOrder | null;
  directingInput: { mergedMontageData: Record<string, unknown> } | null;
  editingParams: { commands: unknown[] } | null;
};

export type MontageJournalDirecting = {
  text: string;
  usedItemIds: string[];
};

export type MontageJournal = {
  directing: MontageJournalDirecting | null;
};

export type MontageCharge = {
  quote: number;
  actual: number | null;
  status: 'quoted' | 'charged' | 'cancelled';
};

export type Montage = {
  id: MontageId;
  projectId: ProjectId;
  createdBy: UserId;
  status: MontageStatus;
  manifest: MontageManifest;
  journal: MontageJournal;
  charge: MontageCharge | null;
  createdAt: Date;
  error: string | null;
};

export type MontageTemplate = {
  id: TemplateId;
  about: Record<
    Language,
    {
      name: string;
      description: string;
    }
  >;
  settings: MontageSettings;
  coverId: MediaId | null;
  coverUrl: string | null;
  referenceMediaId: MediaId | null;
};

export function montageStage(montage: Montage): MontageStage {
  if (montage.status === 'queued') return 'analysis';
  if (!montage.manifest.directingInput) return 'preparation';
  if (!montage.manifest.editingParams) return 'directing';
  return 'editing';
}

export function montageRunning(montage: Montage | undefined | null): boolean {
  return !!montage && montage.status !== 'done' && montage.status !== 'failed';
}

export function montageItemIds(montage: Montage): string[] {
  return montage.manifest.preparationConfig?.includeItemIds ?? [];
}

export function montageItems(montage: Montage, items: readonly Item[]): Item[] {
  return montageItemIds(montage).flatMap((id) =>
    items.filter((item) => item.id === id).slice(0, 1),
  );
}
