import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import {
  analysisJobsState,
  avatarState,
  cachedVariant,
  compressedVariantOf,
  contactsState,
  contributionPromptOf,
  type DownloadState,
  downloadState,
  galleryState,
  inviteState,
  labelsState,
  librarySongsState,
  membersState,
  montagesState,
  moviesState,
  networkState,
  ownSongsState,
  projectSongsState,
  projectsState,
  pushState,
  type SaveStatus,
  saveStatusOf,
  sessionState,
  subscribeAnalysisJobs,
  subscribeAvatar,
  subscribeContacts,
  subscribeContribution,
  subscribeDownloads,
  subscribeGallery,
  subscribeInvites,
  subscribeLabels,
  subscribeMembers,
  subscribeMontages,
  subscribeMovies,
  subscribeNetwork,
  subscribeOwnSongs,
  subscribeProjects,
  subscribePush,
  subscribeSaves,
  subscribeSession,
  subscribeSongs,
  subscribeSuggestions,
  subscribeSystemMedia,
  subscribeUploadStage,
  subscribeUploadStorageBlocks,
  subscribeUploads,
  subscribeVideoMuted,
  suggestionsState,
  systemMediaState,
  type UploadStorageBlock,
  uploadDownloadProgress,
  uploadStorageBlockOf,
  uploadsState,
  variantKey,
  videoMutedState,
  watchMontages,
} from '@/functionality';
import type { Item } from '@/models';
import type { ProjectId, ProjectItemId } from '@/types/id';

function useStore<T>(subscribe: (listener: () => void) => () => void, snapshot: () => T): T {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Подписка на срез стора, зависящий от одного аргумента — проекта или его отсутствия. */
function useScoped<A, T>(
  subscribe: (listener: () => void) => () => void,
  state: (arg: A) => T,
  arg: A,
): T {
  return useStore(
    subscribe,
    useCallback(() => state(arg), [arg, state]),
  );
}

export const useSession = () => useStore(subscribeSession, sessionState);
export const useVideoMuted = () => useStore(subscribeVideoMuted, videoMutedState);

export function useDownloadState(key: string | null): DownloadState | null {
  const read = useCallback(() => downloadState(key), [key]);
  return useSyncExternalStore(subscribeDownloads, read, read);
}

export function useSaveState(id?: string): SaveStatus | null {
  const read = useCallback(() => (id ? saveStatusOf(id) : null), [id]);
  return useSyncExternalStore(subscribeSaves, read, read);
}

const subscribeTransfers = (listener: () => void) => {
  const offDownloads = subscribeDownloads(listener);
  const offSaves = subscribeSaves(listener);
  return () => {
    offDownloads();
    offSaves();
  };
};

export type SelectionTransfers = {
  save: { done: number; failed: number; total: number; progress: number };
  share: { ready: number; total: number; progress: number };
};

/** Сводка сохранения и подготовки к отправке по выбранным кадрам. */
export function useSelectionTransfers(items: readonly Item[]): SelectionTransfers {
  const last = useRef<{ key: string; value: SelectionTransfers } | null>(null);
  const read = useCallback(() => {
    let saveDone = 0;
    let saveFailed = 0;
    let saveSum = 0;
    let shareReady = 0;
    let shareSum = 0;
    for (const item of items) {
      const saved = saveStatusOf(item.id);
      if (saved?.phase === 'done') {
        saveDone += 1;
        saveSum += 1;
      } else if (saved?.phase === 'failed') {
        saveFailed += 1;
        saveSum += 1;
      } else if (saved?.phase === 'saving') {
        saveSum += 1;
      } else if (saved?.phase === 'downloading') {
        const state = downloadState(variantKey(item, 'original'));
        saveSum += state?.phase === 'done' ? 1 : Math.max(0, state?.progress ?? 0);
      }
      const compressed = compressedVariantOf(item);
      const shareKey = variantKey(item, compressed);
      if (shareKey) {
        shareReady += 1;
        if (cachedVariant(item, compressed)) shareSum += 1;
        else {
          const state = downloadState(shareKey);
          shareSum += state?.phase === 'done' ? 1 : Math.max(0, state?.progress ?? 0);
        }
      }
    }
    const total = items.length;
    const value: SelectionTransfers = {
      save: {
        done: saveDone,
        failed: saveFailed,
        total,
        progress: total > 0 ? saveSum / total : 0,
      },
      share: {
        ready: shareReady,
        total,
        progress: total > 0 ? shareSum / total : 0,
      },
    };
    const key = [
      value.save.done,
      value.save.failed,
      Math.round(value.save.progress * 100),
      value.share.ready,
      Math.round(value.share.progress * 100),
    ].join(':');
    if (last.current?.key === key) return last.current.value;
    last.current = { key, value };
    return value;
  }, [items]);
  return useSyncExternalStore(subscribeTransfers, read, read);
}

export function useAccount() {
  const session = useSession();
  return 'account' in session ? session.account : undefined;
}

/** Один опрос монтажей на проект, сколько бы экранов его ни просили. */
export function useMontagePolling(projectId: ProjectId, running: boolean): void {
  useEffect(() => {
    if (!running) return;
    return watchMontages(projectId);
  }, [projectId, running]);
}

export function useAnalysisJobs(projectId: ProjectId) {
  return useScoped(subscribeAnalysisJobs, analysisJobsState, projectId);
}
export function useContributionPrompt(projectId: ProjectId) {
  return useScoped(subscribeContribution, contributionPromptOf, projectId);
}
export const useAvatar = () => useStore(subscribeAvatar, avatarState);
export const useProjects = () => useStore(subscribeProjects, projectsState);
export const useUploads = () => useStore(subscribeUploads, uploadsState);

export function useUploadStorageBlock(projectId: ProjectId | null): UploadStorageBlock | null {
  const read = useCallback(() => uploadStorageBlockOf(projectId), [projectId]);
  return useSyncExternalStore(subscribeUploadStorageBlocks, read, read);
}

/** Срез одной загрузки для плитки: статус, ход отправки и скачивания одним значением. */
export function useUploadStage(localId?: string): string {
  const read = useCallback(() => {
    if (!localId) return '';
    const upload = uploadsState().items.find((item) => item.localId === localId);
    if (!upload) return '';
    const total = upload.partBytes === null ? 0 : Math.ceil(upload.sizeBytes / upload.partBytes);
    const done = Object.keys(upload.parts).length;
    const download = Math.round(uploadDownloadProgress(localId) * 100);
    return `${upload.status}:${done}/${total}:${download}`;
  }, [localId]);
  return useSyncExternalStore(subscribeUploadStage, read, read);
}

/** Сколько байт занято незавершёнными загрузками воспоминания. */
export function useReservedUploadBytes(projectId: ProjectId): number {
  const read = useCallback(
    () =>
      uploadsState()
        .items.filter((item) => item.projectId === projectId)
        .reduce((sum, item) => sum + item.sizeBytes, 0),
    [projectId],
  );
  return useSyncExternalStore(subscribeUploads, read, read);
}
export const useContacts = () => useStore(subscribeContacts, contactsState);
export const useSuggestions = () => useStore(subscribeSuggestions, suggestionsState);
export const usePush = () => useStore(subscribePush, pushState);
export const useNetwork = () => useStore(subscribeNetwork, networkState);
export const useSystemMedia = () => useStore(subscribeSystemMedia, systemMediaState);

export function useProjectCard(projectId: ProjectId) {
  const state = useProjects();
  return state.cards.find((card) => card.id === projectId);
}

export function useGallery(projectId: ProjectId | undefined) {
  return useScoped(subscribeGallery, galleryState, projectId);
}

export function useItem(projectId: ProjectId, itemId: ProjectItemId) {
  const gallery = useGallery(projectId);
  return gallery.items.find((item) => item.id === itemId);
}

export function useMembers(projectId: ProjectId) {
  return useScoped(subscribeMembers, membersState, projectId);
}

export function useLabels(projectId: ProjectId) {
  return useScoped(subscribeLabels, labelsState, projectId);
}

export function useInvite(projectId: ProjectId) {
  return useScoped(subscribeInvites, inviteState, projectId);
}

export function useMontages(projectId: ProjectId | undefined) {
  return useScoped(subscribeMontages, montagesState, projectId);
}

export function useMovies(projectId: ProjectId | undefined) {
  return useScoped(subscribeMovies, moviesState, projectId);
}

export function useProjectSongs(projectId: ProjectId) {
  return useScoped(subscribeSongs, projectSongsState, projectId);
}

export const useLibrarySongs = () => useStore(subscribeSongs, librarySongsState);

export const useOwnSongs = () => useStore(subscribeOwnSongs, ownSongsState);
