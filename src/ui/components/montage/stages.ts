import type { Montage, MontageStage, MontageStageTiming } from '@/models';

export const stageLabel = (stage: MontageStage) => `montage.stage.${stage}` as const;

export const journalStageLabel = (stage: MontageStage) => `montage.journal.${stage}` as const;

export function stageSeconds(timing: MontageStageTiming | undefined, now: number): number | null {
  if (!timing?.startedAt) return null;
  const start = Date.parse(timing.startedAt);
  if (!Number.isFinite(start)) return null;
  const end = timing.finishedAt ? Date.parse(timing.finishedAt) : now;
  if (!Number.isFinite(end)) return null;
  return Math.max(0, (end - start) / 1000);
}

export function montageTiming(
  montage: Montage,
  now: number,
): { startedAt: Date; finishedAt: Date | null; seconds: number | null; toggleable: boolean } {
  const timing = montage.journal.timing ?? {};
  const finished = Object.values(timing)
    .map((entry) => (entry?.finishedAt ? Date.parse(entry.finishedAt) : Number.NaN))
    .filter(Number.isFinite);
  const last = finished.length > 0 ? new Date(Math.max(...finished)) : null;
  const closed = montage.status === 'done' || montage.status === 'failed';
  const finishedAt = closed ? last : null;
  const start = montage.createdAt.getTime();
  let seconds: number | null = null;
  if (closed) {
    seconds = finishedAt ? Math.max(0, (finishedAt.getTime() - start) / 1000) : null;
  } else if (Number.isFinite(start)) {
    seconds = Math.max(0, (now - start) / 1000);
  }
  return { startedAt: montage.createdAt, finishedAt, seconds, toggleable: finishedAt !== null };
}
