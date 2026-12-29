import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { KeyboardController } from 'react-native-keyboard-controller';
import PagerView from 'react-native-pager-view';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createMontage,
  currentToken,
  generateProjectSong,
  loadGallery,
  loadLabels,
  loadLibrarySongs,
  loadMembers,
  loadMontagePreferences,
  loadMontages,
  loadMontageTemplates,
  loadMoreGallery,
  loadProjectSongs,
  loadProjects,
  previewMontage,
  refreshGalleryAll,
  refreshSession,
  updateProject,
} from '@/functionality';
import { isApiError } from '@/integrations/api';
import {
  isDuplicatesLabel,
  itemDate,
  itemThumb,
  type MontagePreferenceCatalog,
  type MontageTemplate,
  songPool,
} from '@/models';
import type { ProjectId } from '@/types/id';
import { goBack } from '@/ui/back';
import { FilterControl } from '@/ui/components/gallery/filter-control';
import {
  filterItems,
  type GalleryFiltersValue,
  isFiltered,
  memoryDays,
  NO_FILTERS,
} from '@/ui/components/gallery/gallery-filters';
import { GalleryViewer, useGalleryViewer } from '@/ui/components/media/gallery-viewer';
import { useMediaInfo } from '@/ui/components/media/info/media-info';
import type { Photo } from '@/ui/components/media/photo-grid';
import { tileOf, viewerOf } from '@/ui/components/media/photo-item';
import { MetaPage } from '@/ui/components/montage/order/meta';
import { MusicPage } from '@/ui/components/montage/order/music';
import { ShotsPage } from '@/ui/components/montage/order/shots';
import { OrderSummary } from '@/ui/components/montage/order/summary';
import { TemplatesPage } from '@/ui/components/montage/order/templates';
import {
  type Draft,
  dimensionsOf,
  dominantOrientation,
  OrderActions,
  OrderHead,
  OrderPage,
  OrderScroll,
  orientationOf,
  STEPS,
  Start,
} from '@/ui/components/montage/order/wizard';
import { money } from '@/ui/format';
import { useGalleryMedia } from '@/ui/gallery-media';
import {
  useAccount,
  useGallery,
  useLabels,
  useLibrarySongs,
  useMembers,
  useMontages,
  useProjectCard,
  useProjectSongs,
} from '@/ui/hooks';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { Text } from '@/ui/kit/primitives/text';
import { offerStorage } from '@/ui/storage-offer';
import { space } from '@/ui/theme';

export default function NewMontageScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = id as ProjectId;
  const project = useProjectCard(projectId);
  const account = useAccount();
  const gallery = useGallery(projectId);
  const projectSongs = useProjectSongs(projectId);
  const library = useLibrarySongs();
  const montages = useMontages(projectId);
  const labels = useLabels(projectId);
  const members = useMembers(projectId);
  const defaultName = project ? `${project.title} ${montages.items.length + 1}` : '';

  const [draft, setDraft] = useState<Draft>(Start);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState(0);
  const [headHeight, setHeadHeight] = useState(0);
  const [templates, setTemplates] = useState<MontageTemplate[] | null>(null);
  const [catalog, setCatalog] = useState<MontagePreferenceCatalog | null>(null);
  const [templateMax, setTemplateMax] = useState(600);
  const [preview, setPreview] = useState<{
    problems: string[];
    estimate: number;
    maximum: number;
    maxSeconds: number;
    maxFiles: number;
    generationQuote: number;
  } | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [payer, setPayer] = useState<'project' | 'user' | null>(null);
  const galleryViewer = useGalleryViewer();
  const mediaInfo = useMediaInfo(projectId, gallery.items);
  const [description, setDescription] = useState('');
  const [filters, setFilters] = useState<GalleryFiltersValue>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const chrome = useSharedValue(0);
  const filterAnim = useSharedValue(0);
  const savedDescription = useRef('');
  const pager = useRef<PagerView>(null);

  const change = (patch: Partial<Draft> | ((was: Draft) => Partial<Draft>)) =>
    setDraft((was) => ({ ...was, ...(typeof patch === 'function' ? patch(was) : patch) }));

  useEffect(() => {
    loadMontageTemplates(projectId).then(setTemplates, () => setTemplates([]));
    loadMontagePreferences(projectId).then(setCatalog, () =>
      setCatalog({ groups: [], preferences: [] }),
    );
    void loadProjects();
    void loadGallery(projectId);
    void loadProjectSongs(projectId).catch(() => undefined);
    void loadLibrarySongs().catch(() => undefined);
    void loadMontages(projectId).catch(() => undefined);
    void loadLabels(projectId).catch(() => undefined);
    void loadMembers(projectId).catch(() => undefined);
  }, [projectId]);

  useEffect(() => {
    if (index === 2) void refreshGalleryAll(projectId).catch(() => undefined);
  }, [index, projectId]);

  const filtered = isFiltered(filters);

  useEffect(() => {
    chrome.value = withTiming(scrolling || filtering || filtered ? 1 : 0, { duration: 220 });
  }, [chrome, scrolling, filtering, filtered]);

  useEffect(() => {
    filterAnim.value = withTiming(filtering ? 1 : 0, { duration: 260 });
  }, [filterAnim, filtering]);

  useEffect(() => {
    if (!project) return;
    setDescription(project.description ?? '');
    savedDescription.current = project.description ?? '';
    setDraft((was) => (was.name ? was : { ...was, name: defaultName }));
  }, [project?.id]);

  const saveDescription = () => {
    if (!project) return;
    const next = (description ?? '').trim();
    if (next === savedDescription.current) return;
    savedDescription.current = next;
    void updateProject(projectId, { description: next });
  };

  const dimensions = dimensionsOf(draft.orientation);
  const prompt = draft.prompt.trim() || null;
  const previewMax =
    preview && preview.maxSeconds > 0 ? Math.floor(preview.maxSeconds) : templateMax;
  const targetMax = Math.max(10, Math.min(templateMax, previewMax));

  useEffect(() => {
    setDraft((was) => (was.targetSeconds > targetMax ? { ...was, targetSeconds: targetMax } : was));
  }, [targetMax]);

  const thumbnails = useMemo(
    () =>
      gallery.items.flatMap((item) => {
        const source = itemThumb(item);
        return source ? [source] : [];
      }),
    [gallery.items],
  );

  useEffect(() => {
    if (draft.includeItemIds.length === 0) {
      setPreview(null);
      return;
    }
    let live = true;
    setPreviewFailed(false);
    const timer = setTimeout(() => {
      previewMontage(projectId, {
        templateId: draft.templateId,
        config: {
          targetSeconds: draft.targetSeconds,
          prompt,
          preferences: draft.preferences,
          dimensions: dimensionsOf(draft.orientation),
          musicIds: draft.musicIds,
          includeItemIds: draft.includeItemIds,
          requiredItemIds: draft.requiredItemIds,
          level: draft.level,
        },
      }).then(
        (answer) => {
          if (live) setPreview(answer);
        },
        () => {
          if (live) setPreviewFailed(true);
        },
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [
    draft.includeItemIds,
    draft.level,
    draft.musicIds,
    draft.orientation,
    draft.preferences,
    draft.requiredItemIds,
    draft.targetSeconds,
    draft.templateId,
    projectId,
    prompt,
  ]);

  const songs = useMemo(
    () => songPool(projectSongs.items, library.items),
    [library.items, projectSongs.items],
  );
  const chosenSongs = songs.filter((song) => draft.musicIds.includes(song.originalId));

  const included = useMemo(() => new Set(draft.includeItemIds), [draft.includeItemIds]);
  const duplicatesLabelId = labels.labels.find(isDuplicatesLabel)?.id;
  // Даты берём у самого воспоминания, а не из подгруженных кадров: там их не все сразу.
  const eventStart = project?.eventStart;
  const eventEnd = project?.eventEnd;
  const dates = useMemo(
    () => (eventStart ? memoryDays(eventStart, eventEnd ?? null) : []),
    [eventStart, eventEnd],
  );

  const shots = useMemo(() => {
    const visible = filterItems(gallery.items, filters, duplicatesLabelId);
    return [...visible].sort((left, right) => {
      const leftAt = itemDate(left).getTime();
      const rightAt = itemDate(right).getTime();
      return filters.sort === 'new' ? leftAt - rightAt : rightAt - leftAt;
    });
  }, [duplicatesLabelId, filters, gallery.items]);

  const media = useGalleryMedia(shots);
  const shotIds = useMemo(() => shots.map((item) => item.id), [shots]);
  const shotId =
    galleryViewer.viewer === null ? null : (shotIds[galleryViewer.viewer.index] ?? null);

  const photos = useMemo<Photo[]>(
    () =>
      shots.map((item) => ({
        ...tileOf(item, media),
        selected: included.has(item.id),
        required: draft.requiredItemIds.includes(item.id),
      })),
    [draft.requiredItemIds, included, media, shots],
  );

  const viewerPhotos = useMemo(() => shots.map((item) => viewerOf(item, media)), [media, shots]);

  const posterShots = useMemo(() => {
    const chosen = shots.filter((item) => draft.includeItemIds.includes(item.id));
    const required = chosen.filter((item) => draft.requiredItemIds.includes(item.id));
    const rest = chosen.filter((item) => !draft.requiredItemIds.includes(item.id));
    return [...required, ...rest].slice(0, 3).flatMap((item) => {
      const uri = itemThumb(item);
      return uri ? [uri] : [];
    });
  }, [draft.includeItemIds, draft.requiredItemIds, shots]);

  const projectFree = project ? project.consumables.money.available : 0;
  const userFree = account ? account.consumables.money.available : 0;
  const estimate = preview?.estimate ?? 0;
  const maximum = preview?.maximum ?? 0;
  const maxFiles = preview?.maxFiles ?? 0;
  const tooManyFiles = maxFiles > 0 && draft.includeItemIds.length > maxFiles;
  const filesProblem = tooManyFiles
    ? t('montage.order.tooManyFiles', {
        count: draft.includeItemIds.length,
        max: maxFiles,
      })
    : null;
  const payFrom: 'project' | 'user' = payer ?? (projectFree >= maximum ? 'project' : 'user');
  const funded = (payFrom === 'project' ? projectFree : userFree) >= maximum;
  const blocked =
    preview === null ||
    preview.problems.length > 0 ||
    tooManyFiles ||
    !funded ||
    busy ||
    photos.length === 0;

  const refreshSongs = useCallback(() => {
    void loadProjectSongs(projectId, true).catch(() => undefined);
  }, [projectId]);

  const musicGenerating = generating || songs.some((song) => song.status === 'generating');
  const generationPrice = preview ? money(preview.generationQuote) : undefined;

  const generateMusic = async () => {
    const token = currentToken();
    if (!token || musicGenerating) return;
    setGenerating(true);
    setMusicError(null);
    try {
      const made = await generateProjectSong(projectId, {
        seconds: Math.min(180, Math.max(45, draft.targetSeconds)),
        prompt: draft.prompt.trim() || null,
        payFrom,
      });
      change((was) => ({
        musicIds: was.musicIds.includes(made.originalId)
          ? was.musicIds
          : [...was.musicIds, made.originalId],
      }));
    } catch (failure) {
      const details = isApiError(failure) ? failure.details : null;
      const reason = details?.reason;
      if (reason === 'storage') {
        const needed = typeof details?.needed === 'number' ? details.needed : 0;
        const free = typeof details?.free === 'number' ? details.free : 0;
        const missing = Math.max(0, needed - free);
        if (missing > 0) {
          setMusicError(null);
          offerStorage(projectId, missing, () => void generateMusic());
        } else {
          setMusicError(t('montage.order.storageError'));
        }
      } else if (reason === 'tokens') {
        setMusicError(t('montage.order.musicTokensError'));
      } else {
        setMusicError(t('montage.order.generateFailed'));
      }
    } finally {
      setGenerating(false);
    }
  };

  const go = (next: number) => {
    saveDescription();
    void KeyboardController.dismiss();
    setScrolling(false);
    setFiltering(false);
    const target = Math.max(0, Math.min(STEPS - 1, next));
    pager.current?.setPage(target);
    setIndex(target);
  };

  const pickTemplate = (template: MontageTemplate) => {
    if (draft.templateId === template.id) {
      setDraft({ ...Start });
      setTemplateMax(600);
      return;
    }
    const sizes = gallery.items.map((item) => item.media.meta.dimensions);
    const max = Math.max(10, Math.min(600, Math.floor(template.maxSeconds)));
    setTemplateMax(max);
    change({
      templateId: template.id,
      name: template.about[account?.language ?? 'ru'].name,
      targetSeconds: Math.min(template.settings.targetSeconds, max),
      orientation: template.settings.dimensions
        ? orientationOf(template.settings.dimensions)
        : dominantOrientation(sizes),
      prompt: template.settings.prompt ?? '',
      preferences: template.settings.preferences,
      musicIds: template.settings.musicIds,
    });
    go(1);
  };

  const chooseSong = (mediaId: string) =>
    change((was) => ({
      musicIds: was.musicIds.includes(mediaId)
        ? was.musicIds.filter((entry) => entry !== mediaId)
        : [...was.musicIds, mediaId],
    }));

  const setShot = (itemId: string, selected: boolean) =>
    change((was) => {
      if (!selected) {
        return {
          includeItemIds: was.includeItemIds.filter((entry) => entry !== itemId),
          requiredItemIds: was.requiredItemIds.filter((entry) => entry !== itemId),
        };
      }
      if (was.includeItemIds.includes(itemId)) return was;
      return { includeItemIds: [...was.includeItemIds, itemId] };
    });

  const toggleRequired = (itemId: string) =>
    change((was) => {
      if (was.requiredItemIds.includes(itemId)) {
        return { requiredItemIds: was.requiredItemIds.filter((entry) => entry !== itemId) };
      }
      return {
        includeItemIds: was.includeItemIds.includes(itemId)
          ? was.includeItemIds
          : [...was.includeItemIds, itemId],
        requiredItemIds: [...was.requiredItemIds, itemId],
      };
    });

  const submit = async () => {
    const token = currentToken();
    if (!token || busy || blocked) return;
    saveDescription();
    setBusy(true);
    setError(null);
    try {
      const made = await createMontage(projectId, {
        templateId: draft.templateId,
        payFrom,
        config: {
          name: draft.name.trim() || defaultName,
          targetSeconds: draft.targetSeconds,
          prompt,
          preferences: draft.preferences,
          dimensions,
          musicIds: draft.musicIds,
          includeItemIds: draft.includeItemIds,
          requiredItemIds: draft.requiredItemIds,
          level: draft.level,
        },
      });
      await refreshSession(true).catch(() => undefined);
      void loadProjects();
      router.replace({
        pathname: '/project/[id]/montage/[montageId]',
        params: { id: projectId, montageId: made.id },
      });
    } catch (failure) {
      const details = isApiError(failure) ? failure.details : null;
      const reason = details?.reason;
      if (reason === 'storage') {
        const needed = typeof details?.needed === 'number' ? details.needed : 0;
        const free = typeof details?.free === 'number' ? details.free : 0;
        const missing = Math.max(0, needed - free);
        if (missing > 0) {
          setError(null);
          offerStorage(projectId, missing, () => void submit());
        } else {
          setError(t('montage.order.error'));
        }
      } else {
        const code = isApiError(failure) ? failure.code : null;
        const status = isApiError(failure) ? failure.status : null;
        setError(
          status === 429
            ? t('montage.order.tooMany')
            : code === 'capacity_exceeded'
              ? t('montage.order.tokensError')
              : t('montage.order.error'),
        );
      }
      setBusy(false);
    }
  };

  const canNext = index < STEPS - 1 || !blocked;

  const emptyShots = index === 2 && draft.includeItemIds.length === 0;
  const selectAllShots = () => {
    // Отмечаем уже показанные кадры сразу, не дожидаясь сети; остальные из полного
    // списка догружаем следом, если пользователь не начал менять выбор.
    const visibleIds = shots.map((item) => item.id);
    if (visibleIds.length === 0) return;
    change({ includeItemIds: visibleIds });
    const shown = new Set(visibleIds);
    void refreshGalleryAll(projectId, true)
      .then((items) => {
        const missing = filterItems(items, filters, duplicatesLabelId)
          .map((item) => item.id)
          .filter((itemId) => !shown.has(itemId));
        if (missing.length === 0) return;
        change((was) => {
          if (!visibleIds.every((itemId) => was.includeItemIds.includes(itemId))) return {};
          return {
            includeItemIds: [
              ...was.includeItemIds,
              ...missing.filter((itemId) => !was.includeItemIds.includes(itemId)),
            ],
          };
        });
      })
      .catch(() => undefined);
  };
  const next = () => {
    if (index === STEPS - 1) {
      void submit();
      return;
    }
    if (emptyShots) {
      if (gallery.items.length > 0) selectAllShots();
      return;
    }
    go(index + 1);
  };

  const bottom = insets.bottom + 100;

  return (
    <View style={styles.root}>
      <View style={styles.pager} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
        {height > 0 ? (
          <PagerView
            ref={pager}
            style={styles.pager}
            initialPage={0}
            offscreenPageLimit={STEPS - 1}
            keyboardDismissMode="on-drag"
            onPageSelected={(event) => {
              void KeyboardController.dismiss();
              setIndex(event.nativeEvent.position);
              setScrolling(false);
              setFiltering(false);
            }}
          >
            <TemplatesPage
              key="templates"
              width={width}
              height={height}
              top={headHeight}
              bottom={bottom}
              templates={templates}
              language={account?.language ?? 'ru'}
              chosenId={draft.templateId}
              covers={thumbnails}
              onChoose={pickTemplate}
            />
            <MetaPage
              key="meta"
              width={width}
              height={height}
              top={headHeight}
              bottom={bottom}
              draft={draft}
              defaultName={defaultName}
              eventDescription={description}
              onEventDescription={setDescription}
              onEventDescriptionDone={saveDescription}
              catalog={catalog}
              language={account?.language ?? 'ru'}
              targetMax={targetMax}
              onChange={change}
            />
            <ShotsPage
              key="shots"
              width={width}
              height={height}
              top={headHeight}
              bottom={insets.bottom + 72}
              photos={photos}
              blankIndex={galleryViewer.viewer?.index ?? null}
              measureRef={galleryViewer.measureTile}
              onOpen={galleryViewer.open}
              onSelect={(index, selected) => {
                const itemId = shotIds[index];
                if (itemId) setShot(itemId, selected);
              }}
              onRequire={(index) => {
                const itemId = shotIds[index];
                if (itemId) toggleRequired(itemId);
              }}
              onScroll={(offset) => {
                const moving = offset > 40;
                if (moving !== scrolling) setScrolling(moving);
              }}
              onLoadOlder={() => void loadMoreGallery(projectId)}
              olderAt={filters.sort === 'old' ? 'end' : 'start'}
            />
            <MusicPage
              key="music"
              width={width}
              height={height}
              top={headHeight}
              bottom={bottom}
              songs={songs}
              musicIds={draft.musicIds}
              onSelect={chooseSong}
              onGenerate={() => void generateMusic()}
              onRefresh={refreshSongs}
              generating={musicGenerating}
              price={generationPrice}
              generationError={musicError}
              active={index === 3}
            />
            <OrderPage key="order" width={width} height={height}>
              <OrderScroll top={headHeight} bottom={bottom}>
                <OrderSummary
                  title={draft.name.trim() || defaultName}
                  seconds={draft.targetSeconds}
                  orientation={draft.orientation}
                  shots={posterShots}
                  group={projectId}
                  shotsCount={draft.includeItemIds.length}
                  requiredCount={draft.requiredItemIds.length}
                  songs={chosenSongs.map((song) => ({
                    name: song.name,
                    author: song.author,
                    coverUrl: song.coverUrl,
                  }))}
                  prompt={prompt}
                  estimate={estimate}
                  maximum={maximum}
                  level={draft.level}
                  onLevel={(level) => {
                    if (level === draft.level) return;
                    change({ level });
                  }}
                  payer={payFrom}
                  onPayer={setPayer}
                  projectFree={projectFree}
                  userFree={userFree}
                  loading={preview === null && !previewFailed}
                  failed={preview === null && previewFailed}
                  problems={
                    filesProblem
                      ? [...(preview?.problems ?? []), filesProblem]
                      : (preview?.problems ?? [])
                  }
                  funded={funded}
                />
                {error ? (
                  <Text role="body" tone="danger">
                    {error}
                  </Text>
                ) : null}
              </OrderScroll>
            </OrderPage>
          </PagerView>
        ) : null}
      </View>
      <BlurBar edge="top">
        <View
          onLayout={(event) =>
            setHeadHeight(event.nativeEvent.layout.height + insets.top + space.s2)
          }
        >
          <OrderHead step={index + 1} />
        </View>
      </BlurBar>
      <OrderActions
        back={() => (index === 0 ? goBack(router) : go(index - 1))}
        next={next}
        label={
          index === 0 && draft.templateId === null
            ? t('montage.order.skip')
            : index === STEPS - 1
              ? t('montage.order.start')
              : emptyShots
                ? t('montage.order.selectAll')
                : t('montage.order.next')
        }
        disabled={!canNext}
        chrome={chrome}
        hidden={scrolling || filtering}
      />
      {filtering ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('action.close')}
          onPress={() => setFiltering(false)}
          style={styles.filterBackdrop}
        />
      ) : null}
      {index === 2 ? (
        <View
          pointerEvents={scrolling || filtering || filtered ? 'box-none' : 'none'}
          style={[styles.sideBar, { bottom: insets.bottom + space.s3 }]}
        >
          <FilterControl
            chrome={chrome}
            anim={filterAnim}
            filtering={filtering}
            full={width - space.s4 * 2}
            onToggle={() => setFiltering((was) => !was)}
            filters={filters}
            labels={labels.labels}
            members={members.members}
            dates={dates}
            fields={{ labels: true, uploaders: true, duplicates: true }}
            onChange={setFilters}
          />
        </View>
      ) : null}
      <GalleryViewer
        photos={viewerPhotos}
        viewer={galleryViewer.viewer}
        onClose={galleryViewer.close}
        onLoadMore={() => void loadMoreGallery(projectId)}
        olderAt={filters.sort === 'old' ? 'end' : 'start'}
        onIndex={galleryViewer.onIndex}
        selected={shotId === null ? undefined : included.has(shotId)}
        onSelect={
          shotId === null
            ? undefined
            : () => setShot(shotId, !draft.includeItemIds.includes(shotId))
        }
        info={mediaInfo}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
  sideBar: {
    position: 'absolute',
    left: space.s4,
    alignItems: 'flex-start',
  },
  filterBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
