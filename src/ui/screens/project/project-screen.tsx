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
  downloadItems,
  loadGallery,
  loadItem,
  loadLabels,
  loadMembers,
  loadMontages,
  loadMoreGallery,
  loadMovies,
  loadProjects,
  localPreviewOf,
  nearDuplicateExtras,
  onUploaded,
  refreshGalleryAll,
  removeItem,
  removeItems,
  removeProjectUploads,
  removeUpload,
  retryUpload,
  saveItemsToPhone,
  sendSuspected,
  setContribution,
  shareItem,
  shareText,
  uploadSessionOf,
} from '@/functionality';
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
import { SelectionBar } from '@/ui/components/gallery/selection-bar';
import { useGalleryFilters } from '@/ui/components/gallery/use-gallery-filters';
import { GalleryScreen } from '@/ui/components/media/gallery-screen';
import { useGalleryViewer } from '@/ui/components/media/gallery-viewer';
import { useMediaInfo } from '@/ui/components/media/info/media-info';
import type { Photo } from '@/ui/components/media/photo-grid';
import { tileOf } from '@/ui/components/media/photo-item';
import { DuplicateThreshold } from '@/ui/components/project/duplicate-threshold';
import { ProjectHeader } from '@/ui/components/project/project-header';
import type { ProjectNotification } from '@/ui/components/project/project-notifications';
import { confirmAction } from '@/ui/confirm';
import { duration } from '@/ui/format';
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
  useUploads,
} from '@/ui/hooks';
import { ScreenLogoButton } from '@/ui/kit/chrome/backdrop';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { IconButton } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Missing } from '@/ui/screens/chrome';
import { space } from '@/ui/theme';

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
  const avatar = useAvatar();
  const account = useAccount();
  const {
    viewer: open,
    setViewer: setOpen,
    measureTile,
    onIndex: onViewerIndex,
  } = useGalleryViewer();
  const [selecting, setSelecting] = useState(false);
  const [duplicatesOn, setDuplicatesOn] = useState(false);
  const [duplicateThreshold, setDuplicateThreshold] = useState(10);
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
  // Снимок на момент открытия просмотрщика: крупная ссылка, пришедшая позже, не должна
  // подменять картинку прямо во время анимации.
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const selection = useGallerySelection<string>();
  const card = (width - space.s4 * 2 - space.s2 * 4) / 3;

  useEffect(() => {
    void loadProjects();
    void loadGallery(projectId);
    void loadLabels(projectId).catch(() => undefined);
    void loadMembers(projectId).catch(() => undefined);
    void loadMontages(projectId, true).catch(() => undefined);
    void loadMovies(projectId, true).catch(() => undefined);
    return onUploaded(async (upload, project) => {
      if (project !== projectId || upload.itemId === null) return;
      await loadItem(projectId, upload.itemId);
    });
  }, [projectId]);

  const pending = useMemo(
    () => uploads.items.filter((upload) => upload.projectId === projectId),
    [uploads.items, projectId],
  );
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
  const contributionPrompt = useContributionPrompt(projectId);
  // Сервер убирает кадр-дубль из воспоминания: перечитываем галерею, чтобы он исчез.
  useEffect(() => {
    if (duplicates.length > 0) void loadGallery(projectId, true);
  }, [duplicates.length, projectId]);

  const duplicatesLabelId = labels.labels.find(isDuplicatesLabel)?.id;
  const visibleOf = useCallback(
    (items: readonly Item[]) => {
      const filtered = filterItems(items, filters);
      // Выключенная кнопка дублей исключает помеченные кадры, включённая — оставляет только их.
      if (duplicatesLabelId === undefined) return filtered;
      return filtered.filter(
        (item) => item.labelIds.includes(duplicatesLabelId) === filters.duplicates,
      );
    },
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
    const filePhoto = (item: (typeof visibleItems)[number]): Photo => {
      // Крупная ссылка нужна только просмотрщику — плитка её не ждёт.
      const tile = tileOf(item);
      // Пока сервер не отдал производные версии, показываем предпросмотр с телефона.
      const local = localPreviewOf(item.id);
      return {
        ...tile,
        source: tile.source ?? local ?? null,
        preview: tile.preview ?? local ?? null,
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
      return {
        id,
        source: poster,
        preview: poster,
        original: null,
        video: upload.kind === 'video',
        playbackUrl: upload.kind === 'video' ? upload.uri : null,
        note:
          upload.kind === 'video' && upload.durationSeconds !== null
            ? duration(upload.durationSeconds)
            : undefined,
        upload:
          upload.status === 'suspected'
            ? { localId: upload.localId, failed: false, duplicate: true }
            : {
                localId: upload.localId,
                failed: upload.status === 'failed',
                onCancel: () => removeUpload(upload.localId),
              },
        capturedAt: upload.capturedAt ? new Date(upload.capturedAt) : null,
      } satisfies Photo;
    };

    const loaded = new Map(visibleItems.map((item) => [item.id, item] as const));
    const existing = new Set(gallery.items.map((item) => item.id));
    const occupied = new Set<string>();
    const entries: { at: number; photo: Photo }[] = [];
    for (const upload of pending) {
      const item = upload.itemId === null ? undefined : loaded.get(upload.itemId);
      if (item) {
        occupied.add(item.id);
        // Пока обработка не назвала настоящую дату, кадр стоит там, где стояла загрузка.
        const date =
          item.media.meta.at === null && upload.capturedAt
            ? new Date(upload.capturedAt)
            : itemDate(item);
        entries.push({ at: date.getTime(), photo: filePhoto(item) });
        continue;
      }
      if (upload.itemId !== null) {
        occupied.add(upload.itemId);
        if (existing.has(upload.itemId)) continue;
      }
      const captured = upload.capturedAt ? new Date(upload.capturedAt) : null;
      entries.push({
        at: (captured ?? new Date()).getTime(),
        photo: sendingPhoto(upload, upload.itemId ?? upload.localId),
      });
    }
    for (const item of visibleItems) {
      if (occupied.has(item.id)) continue;
      entries.push({ at: itemDate(item).getTime(), photo: filePhoto(item) });
    }
    return entries
      .sort((left, right) => (filters.sort === 'new' ? right.at - left.at : left.at - right.at))
      .map((entry) => entry.photo);
  }, [filters, gallery.items, visibleItems, labels.labels, settledPending, selecting, selection]);

  const viewerPhotos = useMemo<Photo[]>(() => {
    if (open === null) return [];
    const large = mediaRef.current.large;
    return photos.map((photo) => ({
      ...photo,
      source: large[photo.id] ?? photo.preview ?? photo.source,
    }));
  }, [open === null, photos]);

  if (!project && projects.status !== 'loading') {
    return <Missing title={t('project.title')} message={t('project.notFound')} />;
  }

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
  }, [contributionPrompt, duplicates, failed, projectId, suspected, t]);
  const expandedHeader = banner || notifications.length > 0;
  const top =
    insets.top + space.s2 + 44 + (expandedHeader ? card + space.s2 * 2 + 2 : 0) + space.s2;
  const edge = insets.top + space.s2 + 44 + space.s2;
  const bottom = insets.bottom + 76;
  const toggle = (id: string) => {
    selection.toggle(id);
  };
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
  const chosen = () => gallery.items.filter((item) => selection.has(item.id));
  const saveSelected = async () => {
    const items = chosen();
    if (items.length === 0) return;
    const result = await saveItemsToPhone(items);
    selection.clear();
    setSelecting(false);
    Alert.alert(t('action.save'), t('project.saved', { count: result.saved }));
  };
  const deleteSelected = () => {
    const items = chosen();
    if (items.length === 0) return;
    confirmAction({
      confirm: t('action.delete'),
      destructive: true,
      onConfirm: () => {
        selection.clear();
        setSelecting(false);
        stopDuplicates();
        void removeItems(
          projectId,
          items.map((item) => item.id),
        ).then(({ failed }) => {
          if (failed > 0) Alert.alert(t('action.delete'), t('project.deleteFailed', { failed }));
        });
      },
    });
  };
  // Метка дублей появляется только здесь, по надобности, и содержимое кладётся в неё.
  const labelDuplicates = async () => {
    const items = chosen();
    if (items.length === 0) return;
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
        items.map((item) => item.id),
      );
      selection.clear();
      stopDuplicates();
    } catch {
      Alert.alert(t('project.duplicatesLabel'), t('common.saveFailed'));
    }
  };
  const shareSelected = async () => {
    const items = chosen();
    if (items.length === 0) return;
    if (items.length === 1) {
      const [one] = items;
      if (one) await shareItem(one);
    } else {
      const issued = await downloadItems(
        projectId,
        items.map((item) => item.id),
      );
      const links = issued.map((link) => link.url);
      if (links.length > 0) await shareText(links.join('\n'));
    }
    selection.clear();
    setSelecting(false);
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
      <Stack.Screen options={{ gestureEnabled: open === null && !selecting }} />
      <View style={styles.root}>
        <GalleryScreen
          photos={photos}
          viewerPhotos={viewerPhotos}
          viewer={open}
          onOpen={async (index, rect) => {
            const photo = photos[index];
            if (!photo) return;
            if (photo.upload?.failed) {
              retryUpload(photo.id);
              return;
            }
            setOpen({ index, rect });
          }}
          onClose={() => setOpen(null)}
          onIndex={onViewerIndex}
          measureRef={measureTile}
          onSelect={
            selecting
              ? (index) => {
                  const photo = photos[index];
                  if (!photo || photo.upload) return;
                  toggle(photo.id);
                }
              : undefined
          }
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
                      disabled={selection.ids.size === 0}
                      onPress={() => void labelDuplicates()}
                    />
                    <IconButton
                      icon={Trash2}
                      label={t('action.delete')}
                      tone="surface"
                      size={52}
                      disabled={selection.ids.size === 0}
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
                    onPress={toggleAll}
                  />
                )}
                <IconButton
                  icon={CopySlash}
                  label={t('action.removeDuplicates')}
                  tone="surface"
                  size={52}
                  on={duplicatesOn}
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
                  void removeItem(projectId, photo.id as ProjectItemId);
                }
          }
          info={mediaInfo}
          header={(chrome) => (
            <>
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
                />
              </BlurBar>
              {selecting ? (
                <SelectionBar top={insets.top + 52} selectedCount={selection.ids.size} />
              ) : null}
            </>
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
