import type { MediaId, MontageId, ProjectId, TemplateId, UserId } from '@/types/id';
import type { Language } from '@/types/language';

import type { Item } from './media';

export const MONTAGE_STAGES = ['analysis', 'material', 'storyboard', 'music', 'render'] as const;

export type MontageStage = (typeof MONTAGE_STAGES)[number];

export type MontageStatus = 'queued' | 'processing' | 'done' | 'failed';

export type MontageLevel = 'low' | 'medium' | 'high';

export type MontageSettings = {
  targetSeconds: number;
  prompt: string | null;
  preferences: string[];
  dimensions: { width: number; height: number };
  musicIds: MediaId[];
  level?: MontageLevel | null;
};

export type MontagePreferenceSelection = {
  id: string;
  groupId: string;
  prompt: string;
};

export type MontageOrder = Omit<MontageSettings, 'preferences'> & {
  preferences: MontagePreferenceSelection[];
  includeItemIds: string[];
  requiredItemIds: string[];
  templateId: string | null;
  name: string | null;
};

export type MontageManifest = {
  preparationConfig: MontageOrder | null;
  directingInput: { mergedMontageData: Record<string, unknown> } | null;
  brief?: { story: string; moments: unknown[] } | null;
  editingParams: { commands: unknown[] } | null;
  musicParams?: { cues: unknown[] } | null;
};

export type MontageJournalDirecting = {
  text: string;
  usedItemIds: string[];
};

export type MontageJournalMusic = {
  text: string;
  usedSongIds: MediaId[];
};

export type MontageStageTiming = {
  startedAt: string;
  finishedAt?: string | null;
};

export type MontageJournal = {
  directing: MontageJournalDirecting | null;
  music?: MontageJournalMusic | null;
  timing?: Partial<Record<MontageStage, MontageStageTiming>>;
};

export type MontageCharge = {
  estimate: number;
  maximum: number;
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

export type MontagePreferenceGroup = {
  id: string;
  about: Record<Language, { name: string; description: string | null; question: string }>;
  multiple: boolean;
  position: number;
};

export type MontagePreference = {
  id: string;
  groupId: string;
  about: Record<Language, { name: string; description: string | null }>;
  prompt: string;
  path: string | null;
  value: unknown;
  position: number;
};

export type MontagePreferenceCatalog = {
  groups: MontagePreferenceGroup[];
  preferences: MontagePreference[];
};

export type MontageTemplateSettings = Omit<MontageSettings, 'dimensions' | 'preferences'> & {
  dimensions: { width: number; height: number } | null;
  preferences: string[];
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
  settings: MontageTemplateSettings;
  coverId: MediaId | null;
  coverUrl: string | null;
  referenceMediaId: MediaId | null;
  maxSeconds: number;
};

export function montageStage(montage: Montage): MontageStage {
  if (montage.status === 'queued') return 'analysis';
  if (!montage.manifest.brief) return 'material';
  if (!montage.manifest.editingParams) return 'storyboard';
  if (!montage.manifest.musicParams) return 'music';
  return 'render';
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
