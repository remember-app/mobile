import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, CopySlash, Tag, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  acceptDuplicate,
  attachItems,
  clearContributionPrompt,
  createLabel,
  dismissDuplicate,
  loadGallery,
  loadItem,
  loadLabels,
  loadMembers,
  loadMontages,
  loadMoreGallery,
  loadMovies,
  loadProjectCard,
  loadProjects,
  localKeyOf,
  localPreviewOf,
  markProjectOpened,
  nearDuplicateExtras,
  onUploaded,
  refreshGalleryAll,
  refreshItems,
  removeItem,
  removeItems,
  removeProjectUploads,
  removeUpload,
  retryDerive,
  retryStorageBlocked,
  retryUpload,
  saveItemsToPhone,
  sendSuspected,
  setContribution,
  shareItems,
  uploadSessionOf,
} from '@/functionality';
import { isApiError } from '@/integrations/api';
import {
  canCreateMontage,
  DUPLICATES_LABEL_COLOR,
  displayName,
  type Item,
  isDuplicatesLabel,
  itemDate,
  type MediaKind,
} from '@/models';
import type { ProjectId, ProjectItemId } from '@/types/id';
import { goBack } from '@/ui/back';
import { LoadError } from '@/ui/components/feedback/load-error';
import { GallerySkeleton } from '@/ui/components/feedback/skeletons';
import { filterItems, isFiltered, memoryDays } from '@/ui/components/gallery/gallery-filters';
import { SelectionActions } from '@/ui/components/gallery/selection-actions';
import { useGalleryFilters } from '@/ui/components/gallery/use-gallery-filters';
import { GalleryScreen } from '@/ui/components/media/gallery-screen';
import { useGalleryViewer } from '@/ui/components/media/gallery-viewer';
import { useMediaInfo } from '@/ui/components/media/info/media-info';
import type { Photo } from '@/ui/components/media/photo-grid';
import { tileOf } from '@/ui/components/media/photo-item';
import type { TileUpload } from '@/ui/components/media/photo-tile';
import { MovieViewer } from '@/ui/components/movie/movie-viewer';
import { DuplicateThreshold } from '@/ui/components/project/duplicate-threshold';
import { ProjectHeader } from '@/ui/components/project/project-header';
import type { ProjectNotification } from '@/ui/components/project/project-notifications';
import { confirmAction } from '@/ui/confirm';
import { videoDuration } from '@/ui/format';
import { useGalleryMedia } from '@/ui/gallery-media';
import { useGallerySelection } from '@/ui/gallery-selection';
import {
  useAccount,
  useAvatar,
  useContributionPrompt,
  useGallery,
  useLabels,
  useMembers,
  useMontages,
  useProjectCard,
  useProjects,
  useSelectionTransfers,
  useUploadStorageBlock,
  useUploads,
} from '@/ui/hooks';
import { ScreenLogoButton } from '@/ui/kit/chrome/backdrop';
import { Board, pageBody } from '@/ui/kit/chrome/bars';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { IconButton } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { BackBar, Missing } from '@/ui/screens/chrome';
import { offerUploadStorage } from '@/ui/storage-offer';
import { space } from '@/ui/theme';

const DERIVE_POLL_MS = 1000;

export default function ProjectScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = id as ProjectId;
  const projects = useProjects();
  const project = useProjectCard(projectId);
  const gallery = useGallery(projectId);
  const mediaInfo = useMediaInfo(projectId, gallery.items);
  const labels = useLabels(projectId);
  const members = useMembers(projectId);
  const montages = useMontages(projectId);
  const uploads = useUploads();
  const storageBlock = useUploadStorageBlock(projectId);
  const avatar = useAvatar();
  const account = useAccount();
  const {
    viewer: open,
    setViewer: setOpen,
    measureTile,
    onIndex: onViewerIndex,
  } = useGalleryViewer();
  const [selecting, setSelecting] = useState(false);
  const [batch, setBatch] = useState<'save' | 'share' | null>(null);
  const [viewingMovie, setViewingMovie] = useState<string | null>(null);
  const [duplicatesOn, setDuplicatesOn] = useState(false);
  const [duplicateThreshold, setDuplicateThreshold] = useState(10);
  const [missing, setMissing] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [lookupTry, setLookupTry] = useState(0);
  // Все кадры воспоминания, а не только загруженная страница: подбор идёт по ним.
  const duplicatePool = useRef<Item[]>([]);
  const thresholdRef = useRef(duplicateThreshold);
  thresholdRef.current = duplicateThreshold;
  const duplicatesOnRef = useRef(duplicatesOn);
  duplicatesOnRef.current = duplicatesOn;
  // Фильтр «только фото» включаем существующим фильтром галереи, а прежний возвращаем на выходе.
  const savedKinds = useRef<MediaKind[]>([]);
  const stopDuplicates = () => {
    if (!duplicatesOnRef.current) return;
    setDuplicatesOn(false);
    duplicatePool.current = [];
    if (filters.kinds.length === 1 && filters.kinds[0] === 'photo') {
      setFilters({ ...filters, kinds: savedKinds.current });
    }
  };
  const { filters, setFilters } = useGalleryFilters();
  const media = useGalleryMedia(gallery.items);
  const selection = useGallerySelection<string>();
  const selectedIds = useMemo(() => new Set(selection.list), [selection.list]);
  const chosenItems = useMemo(
    () => gallery.items.filter((item) => selectedIds.has(item.id)),
    [gallery.items, selectedIds],
  );
  const transfers = useSelectionTransfers(chosenItems);
  const card = (width - space.s4 * 2 - space.s2 * 4) / 3;

  useEffect(() => {
    if (project) {
      setMissing(false);
      setLookupFailed(false);
      return;
    }
    if (projects.status === 'loading') return;
    let live = true;
    setLookupFailed(false);
    void loadProjectCard(projectId).then(
      () => undefined,
      (error) => {
        if (!live) return;
        if (isApiError(error) && [400, 403, 404].includes(error.status)) setMissing(true);
        else setLookupFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [project, projectId, projects.status, lookupTry]);

  useEffect(() => {
    markProjectOpened(projectId);
    void loadProjects();
    void loadGallery(projectId);
    void loadLabels(projectId).catch(() => undefined);
    void loadMembers(projectId).catch(() => undefined);
    void loadMontages(projectId).catch(() => undefined);
    void loadMovies(projectId).catch(() => undefined);
    return onUploaded(async (upload, project) => {
      if (project !== projectId || upload.itemId === null) return;
      await loadItem(projectId, upload.itemId);
    });
  }, [projectId]);

  // Свежие кадры после загрузки читаются один раз; пока идёт обработка, спрашиваем их,
  // чтобы превью и производные версии появлялись сами, без повторного входа на экран.
  // Список кадров в опросе меняется — таймер продолжает идти, а не перезапускается на каждом.
  const pendingDerives = useRef<ProjectItemId[]>([]);
  pendingDerives.current = gallery.items
    .filter((item) => item.derive === 'queued' || item.derive === 'running')
    .map((item) => item.id);
  const hasPendingDerives = pendingDerives.current.length > 0;
  useEffect(() => {
    if (!hasPendingDerives) return;
    const tick = () => {
      const ids = pendingDerives.current;
      if (ids.length > 0) void refreshItems(projectId, ids).catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, DERIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [hasPendingDerives, projectId]);

  const pending = useMemo(
    () => uploads.items.filter((upload) => upload.projectId === projectId),
    [uploads.items, projectId],
  );
  useEffect(() => {
    if (!storageBlock || storageBlock.projectId !== projectId) return;
    offerUploadStorage(
      projectId,
      storageBlock.missing,
      () => retryStorageBlocked(projectId),
      () => router.navigate({ pathname: '/profile', params: { storage: '1' } }),
    );
  }, [projectId, router, storageBlock]);
  // Ход отправки меняется на каждую часть файла. Список кадров пересобирается только когда
  // меняется состав загрузок, иначе галерея перестраивается на каждый тик прогресса.
  const uploadsKey = pending
    .map((upload) =>
      [
        upload.localId,
        upload.status,
        upload.itemId ?? '',
        upload.posterUri ?? '',
        upload.kind,
        upload.uri,
        upload.durationSeconds ?? '',
        upload.capturedAt ?? '',
      ].join(':'),
    )
    .join('|');
  const settledPending = useMemo(() => pending, [uploadsKey]);
  const failed = useMemo(() => pending.filter((upload) => upload.status === 'failed'), [pending]);
  // Счёт текущей загрузки: пока он есть, главная кнопка показывает её ход и не нажимается.
  const uploadProgress = uploadSessionOf(projectId);
  const duplicates = useMemo(
    () => uploads.duplicates.filter((entry) => entry.projectId === projectId),
    [uploads.duplicates, projectId],
  );
  const suspected = useMemo(
    () => pending.filter((upload) => upload.status === 'suspected'),
    [pending],
  );
  const deriveFailed = useMemo(
    () => gallery.items.filter((item) => item.derive === 'failed'),
    [gallery.items],
  );
  const contributionPrompt = useContributionPrompt(projectId);
  // Сервер убирает кадр-дубль из воспоминания: перечитываем галерею, чтобы он исчез.
  useEffect(() => {
    if (duplicates.length > 0) void loadGallery(projectId, true);
  }, [duplicates.length, projectId]);

  const duplicatesLabelId = labels.labels.find(isDuplicatesLabel)?.id;
  const visibleOf = useCallback(
    (items: readonly Item[]) => filterItems(items, filters, duplicatesLabelId),
    [duplicatesLabelId, filters],
  );
  const visibleItems = useMemo(() => visibleOf(gallery.items), [gallery.items, visibleOf]);
  // Полный список воспоминания: операции «всё» и фильтры считаются по нему, а не по загруженной странице.
  const complete = gallery.status === 'ready' && gallery.nextCursor === null;
  const [loadingAll, setLoadingAll] = useState(false);
  useEffect(() => {
    if (!isFiltered(filters) || complete) {
      setLoadingAll(false);
      return;
    }
    setLoadingAll(true);
    void refreshGalleryAll(projectId)
      .catch(() => undefined)
      .finally(() => setLoadingAll(false));
  }, [complete, filters, projectId]);
  // Даты берём у самого воспоминания: иначе доступны только дни из уже подгруженных кадров.
  const eventStart = project?.eventStart;
  const eventEnd = project?.eventEnd;
  const dates = useMemo(
    () => (eventStart ? memoryDays(eventStart, eventEnd ?? null) : []),
    [eventStart, eventEnd],
  );

  // Загрузка и кадр — это одна запись списка: пока загрузка жива, она показывает свой кадр,
  // поэтому место не меняется ни по ходу отправки, ни после неё.
  const photos = useMemo<Photo[]>(() => {
    const labelColors = new Map(labels.labels.map((label) => [label.id, label.color]));
    const uploadOf = (upload: (typeof pending)[number]): TileUpload =>
      upload.status === 'suspected'
        ? { localId: upload.localId, failed: false, duplicate: true }
        : {
            localId: upload.localId,
            failed: upload.status === 'failed',
            // Загруженный файл уже на сервере: отменить его на этой плите уже нельзя.
            onCancel: upload.itemId === null ? () => removeUpload(upload.localId) : undefined,
          };
    const filePhoto = (
      item: (typeof visibleItems)[number],
      upload?: (typeof pending)[number],
    ): Photo => {
      // Крупная ссылка нужна только просмотрщику — плитка её не ждёт.
      const tile = tileOf(item);
      // Свой кадр показываем с локального предпросмотра всю сессию — без подмены на
      // серверное превью, иначе плитка на миг обнажается при каждой обработке.
      const local = localPreviewOf(item.id);
      const video = item.kind === 'video';
      const length = video ? (tile.duration ?? upload?.durationSeconds ?? null) : null;
      return {
        ...tile,
        key: localKeyOf(item.id),
        source: local ?? tile.source ?? null,
        preview: local ?? tile.preview ?? null,
        duration: length,
        note: video ? videoDuration(length) : tile.note,
        upload: upload ? uploadOf(upload) : undefined,
        selected: selecting ? selection.has(item.id) : undefined,
        author:
          filters.uploaderIds.length > 0
            ? displayName(item.uploader?.name, item.uploader?.username) || null
            : null,
        authorAvatarUrl: filters.uploaderIds.length > 0 ? (item.uploader?.avatarUrl ?? null) : null,
        labelColors:
          filters.labelIds.length > 0
            ? item.labelIds.flatMap((labelId) => {
                const tint = labelColors.get(labelId);
                return tint ? [tint] : [];
              })
            : undefined,
      } satisfies Photo;
    };
    const sendingPhoto = (upload: (typeof pending)[number], id: string): Photo => {
      const poster = upload.posterUri;
      const video = upload.kind === 'video';
      return {
        id,
        key: upload.localId,
        source: poster,
        preview: poster,
        original: null,
        video,
        playbackUrl: video ? upload.uri : null,
        duration: video ? upload.durationSeconds : null,
        note: video ? videoDuration(upload.durationSeconds) : undefined,
        upload: uploadOf(upload),
        capturedAt: upload.capturedAt ? new Date(upload.capturedAt) : null,
      } satisfies Photo;
    };

    const loaded = new Map(visibleItems.map((item) => [item.id, item] as const));
    const occupied = new Set<string>();
    const entries: { at: number; tie: string; photo: Photo }[] = [];
    for (const upload of pending) {
      if (upload.itemId !== null) occupied.add(upload.itemId);
      const item = upload.itemId === null ? undefined : loaded.get(upload.itemId);
      const captured = upload.capturedAt ? new Date(upload.capturedAt) : null;
      if (item) {
        // Пока загрузка числится в списке, плиткой остаётся она: кольцо прогресса
        // доигрывает до конца и только потом уступает место кадру.
        const date = item.media.meta.at === null && captured ? captured : itemDate(item);
        entries.push({ at: date.getTime(), tie: item.id, photo: filePhoto(item, upload) });
        continue;
      }
      entries.push({
        at: (captured ?? new Date()).getTime(),
        tie: upload.itemId ?? upload.localId,
        photo: sendingPhoto(upload, upload.itemId ?? upload.localId),
      });
    }
    for (const item of visibleItems) {
      if (occupied.has(item.id)) continue;
      entries.push({ at: itemDate(item).getTime(), tie: item.id, photo: filePhoto(item) });
    }
    const direction = filters.sort === 'new' ? 1 : -1;
    return entries
      .sort(
        (left, right) =>
          direction *
          (left.at - right.at || (left.tie < right.tie ? -1 : left.tie > right.tie ? 1 : 0)),
      )
      .map((entry) => entry.photo);
  }, [
    filters,
    gallery.items,
    visibleItems,
    labels.labels,
    projectId,
    settledPending,
    selecting,
    selection,
  ]);

  const viewerPhotos = useMemo<Photo[]>(
    () =>
      photos.map((photo) => ({
        ...photo,
        preview: photo.source,
        source: media.large[photo.id] ?? photo.source,
      })),
    [media.large, photos],
  );

  const title = project?.title ?? t('project.title');
  const loading = !project || (gallery.status === 'loading' && gallery.items.length === 0);
  const empty =
    !loading &&
    gallery.status !== 'error' &&
    photos.length === 0 &&
    Math.max(project?.itemCount ?? 0, gallery.items.length) === 0;
  const banner = montages.items.length > 0;
  // Одно место для всех уведомлений: они живут внутри верхней плашки, а не отдельной полосой.
  const notifications = useMemo<ProjectNotification[]>(() => {
    const list: ProjectNotification[] = [];
    const duplicateCount = duplicates.length + suspected.length;
    if (duplicateCount > 0) {
      list.push({
        id: 'duplicates',
        question: t('project.duplicatesQuestion', { count: duplicateCount }),
        actions: [
          {
            label: t('project.keepDuplicates'),
            onPress: () => {
              void (async () => {
                for (const skip of [...duplicates]) {
                  const itemId = await acceptDuplicate(skip.uploadId);
                  if (itemId) await loadItem(projectId, itemId);
                }
              })();
              for (const item of suspected) sendSuspected(item.localId);
            },
          },
          {
            label: t('project.hideDuplicates'),
            primary: true,
            onPress: () => {
              for (const skip of duplicates) dismissDuplicate(skip.uploadId);
              for (const item of suspected) void removeUpload(item.localId);
            },
          },
        ],
      });
    }
    if (failed.length > 0) {
      list.push({
        id: 'failed',
        question: t('project.uploadsFailed', { count: failed.length }),
        actions: [
          {
            label: t('project.retryUploads'),
            primary: true,
            onPress: () => {
              for (const upload of failed) retryUpload(upload.localId);
            },
          },
          {
            label: t('project.cancelUploads'),
            onPress: () => void removeProjectUploads(projectId),
          },
        ],
      });
    }
    if (deriveFailed.length > 0) {
      list.push({
        id: 'derive',
        question: t('project.deriveFailed', { count: deriveFailed.length }),
        actions: [
          {
            label: t('upload.retry'),
            primary: true,
            onPress: () => {
              for (const item of deriveFailed) {
                void retryDerive(projectId, item.id).catch(() => undefined);
              }
            },
          },
        ],
      });
    }
    if (contributionPrompt) {
      const answer = (contribution: 'more_coming' | 'done') => {
        clearContributionPrompt(projectId);
        void setContribution(projectId, contribution).catch(() => undefined);
      };
      list.push({
        id: 'contribution',
        question: t('picker.contributionMessage'),
        actions: [
          { label: t('members.moreComing'), onPress: () => answer('more_coming') },
          { label: t('members.done'), primary: true, onPress: () => answer('done') },
        ],
      });
    }
    return list;
  }, [contributionPrompt, deriveFailed, duplicates, failed, projectId, suspected, t]);
  // Возврат после всех хуков: удалённое воспоминание не должно менять их число в кадре.
  if (!project && projects.status !== 'loading') {
    if (missing) {
      return <Missing title={t('project.title')} message={t('project.notFound')} />;
    }
    if (lookupFailed) {
      return (
        <Board bar={<BackBar title={t('project.title')} />} body={pageBody}>
          <LoadError onRetry={() => setLookupTry((value) => value + 1)} />
        </Board>
      );
    }
  }
  const expandedHeader = banner || notifications.length > 0;
  const top =
    insets.top + space.s2 + 44 + (expandedHeader ? card + space.s2 * 2 + 2 : 0) + space.s2;
  const edge = insets.top + space.s2 + 44 + space.s2;
  const bottom = insets.bottom + 76;
  const allSelected =
    complete && visibleItems.length > 0 && visibleItems.every((item) => selection.has(item.id));

  const toggleDuplicates = async () => {
    if (duplicatesOnRef.current) {
      // Выделение остаётся: после подбора порога с ним работают кнопки действий.
      stopDuplicates();
      return;
    }
    savedKinds.current = filters.kinds;
    setDuplicatesOn(true);
    const nextFilters = { ...filters, kinds: ['photo'] as MediaKind[] };
    setFilters(nextFilters);
    let items: Item[];
    try {
      items = await refreshGalleryAll(projectId);
    } catch {
      return;
    }
    if (!duplicatesOnRef.current) return;
    // Дубли ищем среди полного набора, прошедшего текущие фильтры.
    duplicatePool.current = filterItems(items, nextFilters, duplicatesLabelId);
    selection.replace(nearDuplicateExtras(duplicatePool.current, thresholdRef.current));
  };
  const changeDuplicateThreshold = (value: number) => {
    setDuplicateThreshold(value);
    thresholdRef.current = value;
    // Пока полный список не пришёл, бегунок просто запоминает положение.
    selection.replace(nearDuplicateExtras(duplicatePool.current, value));
  };
  const toggleAll = () => {
    stopDuplicates();
    if (allSelected) {
      selection.clear();
      return;
    }
    void refreshGalleryAll(projectId)
      .then((items) => selection.replace(visibleOf(items).map((item) => item.id)))
      .catch(() => undefined);
  };
  const saveSelected = async () => {
    if (chosenItems.length === 0 || batch) return;
    setBatch('save');
    try {
      const result = await saveItemsToPhone(chosenItems);
      selection.clear();
      setSelecting(false);
      const lines = [t('project.saved', { count: result.saved })];
      if (result.failed > 0) lines.push(t('project.saveFailed', { count: result.failed }));
      Alert.alert(t('action.save'), lines.join('\n'));
    } finally {
      setBatch(null);
    }
  };
  const deleteSelected = () => {
    if (chosenItems.length === 0 || batch) return;
    confirmAction({
      confirm: t('action.delete'),
      destructive: true,
      onConfirm: () => {
        selection.clear();
        setSelecting(false);
        stopDuplicates();
        void removeItems(
          projectId,
          chosenItems.map((item) => item.id),
        ).then(({ failed }) => {
          if (failed > 0) Alert.alert(t('action.delete'), t('project.deleteFailed', { failed }));
        });
      },
    });
  };
  // Метка дублей появляется только здесь, по надобности, и содержимое кладётся в неё.
  const labelDuplicates = async () => {
    if (chosenItems.length === 0 || batch) return;
    try {
      const label =
        labels.labels.find(isDuplicatesLabel) ??
        (await createLabel(projectId, {
          name: t('project.duplicatesLabel'),
          color: DUPLICATES_LABEL_COLOR,
        }));
      await attachItems(
        projectId,
        label.id,
        chosenItems.map((item) => item.id),
      );
      selection.clear();
      stopDuplicates();
    } catch {
      Alert.alert(t('project.duplicatesLabel'), t('common.saveFailed'));
    }
  };
  const shareSelected = async () => {
    if (chosenItems.length === 0 || batch) return;
    if (transfers.share.ready < chosenItems.length) {
      Alert.alert(
        t('action.share'),
        t('media.shareProcessing', { count: chosenItems.length - transfers.share.ready }),
      );
      return;
    }
    setBatch('share');
    try {
      const result = await shareItems(chosenItems);
      if (result.outcome === 'shared') {
        selection.clear();
        setSelecting(false);
        return;
      }
      if (result.outcome === 'processing') {
        Alert.alert(t('action.share'), t('media.shareProcessing', { count: result.count }));
        return;
      }
      Alert.alert(t('action.share'), t('media.shareFailed'));
    } finally {
      setBatch(null);
    }
  };
  const pick = () => router.navigate({ pathname: '/project/[id]/pick', params: { id: projectId } });
  const create = () =>
    router.navigate({ pathname: '/project/[id]/new-montage', params: { id: projectId } });
  const canCreate = canCreateMontage(project);

  // Хотя бы один фильтр: боковые кнопки закреплены, главная сужена; в выборе её нет вовсе.
  const filtered = isFiltered(filters);
  const primary = selecting
    ? undefined
    : {
        kind: 'single' as const,
        label: uploadProgress
          ? t('project.uploadedOf', {
              done: uploadProgress.done,
              total: uploadProgress.total,
            })
          : canCreate
            ? t('montage.create')
            : t('project.add'),
        disabled: uploadProgress !== null,
        onPress: canCreate ? create : pick,
      };

  return (
    <>
      <Stack.Screen
        options={{ gestureEnabled: open === null && !selecting && viewingMovie === null }}
      />
      <View style={styles.root}>
        <GalleryScreen
          photos={photos}
          viewerPhotos={viewerPhotos}
          viewer={open}
          onOpen={async (index, rect) => {
            const photo = photos[index];
            if (!photo) return;
            const upload = pending.find((entry) => entry.localId === photo.id);
            if (upload?.status === 'blocked') {
              retryStorageBlocked(projectId);
              return;
            }
            if (photo.upload?.failed) {
              retryUpload(photo.id);
              return;
            }
            setOpen({ index, rect });
          }}
          onClose={() => setOpen(null)}
          onIndex={onViewerIndex}
          measureRef={measureTile}
          onSelect={(index, selected) => {
            const photo = photos[index];
            if (!photo || photo.upload || batch) return;
            if (selected) selection.select(photo.id);
            else selection.deselect(photo.id);
          }}
          onLoadMore={() => void loadMoreGallery(projectId)}
          padding={{ top: edge, bottom }}
          selection={selection}
          hud={{
            // Если фильтры спрятали всё, кнопки должны остаться: иначе фильтр не выключить.
            showWhenEmpty: gallery.items.length > 0 && visibleItems.length === 0,
            primary,
            keepPrimary: filtered,
            revealActions: filtered,
            rightButtons: 1,
            canSelect: true,
            onSelectingChange: (next) => {
              setSelecting(next);
              if (!next) {
                selection.clear();
                stopDuplicates();
              }
            },
            filters,
            onFiltersChange: setFilters,
            filterFields: { labels: true, uploaders: true, duplicates: true },
            labels: labels.labels,
            members: members.members,
            dates,
            bottom: insets.bottom + space.s3,
            selectionTools: (
              <>
                {duplicatesOn ? (
                  <>
                    <IconButton
                      icon={Tag}
                      label={t('project.duplicatesLabel')}
                      tone="surface"
                      size={52}
                      disabled={selection.ids.size === 0 || batch !== null}
                      onPress={() => void labelDuplicates()}
                    />
                    <IconButton
                      icon={Trash2}
                      label={t('action.delete')}
                      tone="surface"
                      size={52}
                      disabled={selection.ids.size === 0 || batch !== null}
                      onPress={deleteSelected}
                    />
                  </>
                ) : (
                  <IconButton
                    icon={Check}
                    label={t('picker.selectAll')}
                    tone="surface"
                    size={52}
                    on={allSelected}
                    disabled={batch !== null}
                    onPress={toggleAll}
                  />
                )}
                <IconButton
                  icon={CopySlash}
                  label={t('action.removeDuplicates')}
                  tone="surface"
                  size={52}
                  on={duplicatesOn}
                  activeTone="plain"
                  disabled={batch !== null}
                  onPress={toggleDuplicates}
                />
              </>
            ),
            renderSelectionActions: (progress) =>
              duplicatesOn ? (
                <DuplicateThreshold
                  value={duplicateThreshold}
                  onChange={changeDuplicateThreshold}
                  bottom={insets.bottom + space.s3 + 52 + space.s2}
                />
              ) : (
                <SelectionActions
                  progress={progress}
                  bottom={insets.bottom + space.s3 + 52 + space.s2}
                  onSave={saveSelected}
                  onDelete={deleteSelected}
                  onShare={shareSelected}
                  saving={
                    batch === 'save'
                      ? {
                          progress: transfers.save.progress,
                          label:
                            transfers.save.progress < 1
                              ? t('media.downloading')
                              : t('media.saving'),
                        }
                      : undefined
                  }
                  sharing={
                    batch === 'share'
                      ? { progress: transfers.share.progress, label: t('media.preparing') }
                      : undefined
                  }
                  disabled={batch !== null}
                />
              ),
          }}
          author={displayName(account?.name, account?.username) || undefined}
          authorAvatarUrl={avatar.url}
          onDelete={
            selecting
              ? undefined
              : (photo) => {
                  setOpen(null);
                  if (pending.some((upload) => upload.localId === photo.id)) {
                    void removeUpload(photo.id);
                    return;
                  }
                  void removeItem(projectId, photo.id as ProjectItemId).catch(() => {
                    Alert.alert(t('action.delete'), t('project.deleteFailed', { failed: 1 }));
                  });
                }
          }
          info={mediaInfo}
          header={(chrome) => (
            <BlurBar edge="top">
              <ProjectHeader
                projectId={projectId}
                title={title}
                card={card}
                progress={chrome}
                notifications={notifications}
                onBack={() => goBack(router)}
                onMembers={() =>
                  router.navigate({ pathname: '/project/[id]/info', params: { id: projectId } })
                }
                onMovie={setViewingMovie}
              />
            </BlurBar>
          )}
          loading={loading ? <GallerySkeleton top={top} bottom={bottom} /> : undefined}
          empty={
            gallery.status === 'error' ? (
              <LoadError onRetry={() => void loadGallery(projectId, true)} />
            ) : (
              <>
                <View style={[styles.emptyFill, { paddingTop: top, paddingBottom: bottom }]}>
                  {loadingAll ? (
                    <View style={styles.centre}>
                      <CircularSpinner size={28} />
                    </View>
                  ) : null}
                </View>
                {empty && !loadingAll ? (
                  <ScreenLogoButton label={t('project.add')} onPress={pick} />
                ) : null}
              </>
            )
          }
        />
        {viewingMovie ? (
          <MovieViewer
            projectId={projectId}
            movieId={viewingMovie}
            onClose={() => setViewingMovie(null)}
          />
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  emptyFill: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space.s6,
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideBar: {
    position: 'absolute',
    left: space.s4,
    right: space.s4,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  filterBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  rightButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
  },
});
