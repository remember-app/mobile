import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronDown, ImageOff, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  beginUploadSession,
  cancelAssetStream,
  type DeviceAsset,
  type DeviceCollection,
  deviceAssetInCloud,
  deviceMediaAllowed,
  fillUpload,
  galleryState,
  loadDeviceAssets,
  loadProjects,
  markPrepareFailed,
  markSuspected,
  noteDownloadProgress,
  prepareUploadPreview,
  promptContribution,
  refreshGalleryAll,
  removeUploads,
  reserveUploads,
  resolveDeviceAsset,
  setContribution,
  settleUploadSession,
  startAssetStream,
  startStreamUpload,
} from '@/functionality';
import type { Item } from '@/models';
import type { ProjectId } from '@/types/id';
import { goBack } from '@/ui/back';
import { GallerySkeleton } from '@/ui/components/feedback/skeletons';
import { GalleryLayer } from '@/ui/components/gallery/gallery-layer';
import { useGalleryFilters } from '@/ui/components/gallery/use-gallery-filters';
import { GalleryScreen } from '@/ui/components/media/gallery-screen';
import { useGalleryViewer } from '@/ui/components/media/gallery-viewer';
import type { Photo } from '@/ui/components/media/photo-grid';
import { deviceTileOf, deviceViewerOf } from '@/ui/components/media/photo-item';
import { useGallerySelection } from '@/ui/gallery-selection';
import { useProjectCard, useReservedUploadBytes } from '@/ui/hooks';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { BackButton, Button, IconButton } from '@/ui/kit/controls/button';
import { PRESS, useReducedMotion } from '@/ui/kit/internal/interaction';
import { Text } from '@/ui/kit/primitives/text';
import { offerStorage } from '@/ui/storage-offer';
import { radius, space, useTheme } from '@/ui/theme';

const PAGE = 60;
const RANGE_PAGE = 300;

type Resolved = {
  uri: string;
  previewUri: string;
  fileName: string;
  kind: DeviceAsset['kind'];
  sizeBytes: number;
  width: number;
  height: number;
  capturedAt: string | null;
  durationSeconds: number | null;
};

const COLLECTIONS = ['all', 'favorites'] as const satisfies readonly DeviceCollection[];

const LABELS = {
  all: 'picker.all',
  favorites: 'picker.favorites',
} as const;

export default function PickScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProjectCard(id as ProjectId);
  const reserved = useReservedUploadBytes(id as ProjectId);
  const { color } = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [assets, setAssets] = useState<DeviceAsset[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [collection, setCollection] = useState<DeviceCollection>('all');
  const [menu, setMenu] = useState(false);
  const collectionRef = useRef(collection);
  collectionRef.current = collection;
  const loadingMore = useRef(false);
  const loadingRange = useRef(false);
  const selection = useGallerySelection<string>();
  const { filters, setFilters } = useGalleryFilters();
  // Двойное нажатие не должно добавить набор дважды, хотя экран уже закрывается.
  const busy = useRef(false);
  const [datesOnly, setDatesOnly] = useState(false);
  const allSelected = useRef(false);
  const [selecting, setSelecting] = useState(true);
  const {
    viewer: preview,
    open: openPreview,
    close: closePreview,
    measureTile,
    onIndex,
  } = useGalleryViewer();
  const [closingPreview, setClosingPreview] = useState(false);
  useEffect(() => {
    if (preview === null) setClosingPreview(false);
  }, [preview]);
  const resolved = useRef(new Map<string, Awaited<ReturnType<typeof resolveDeviceAsset>>>());
  const resolving = useRef(
    new Map<string, Promise<Awaited<ReturnType<typeof resolveDeviceAsset>>>>(),
  );
  const available = project
    ? Math.max(0, project.consumables.storage.total - project.consumables.storage.used - reserved)
    : null;
  const availableRef = useRef(available);
  availableRef.current = available;
  // Даты воспоминания — целые дни: утро первого дня входит так же, как и весь последний.
  const from = project?.eventStart
    ? new Date(
        project.eventStart.getFullYear(),
        project.eventStart.getMonth(),
        project.eventStart.getDate(),
      ).getTime()
    : null;
  // Конец мероприятия — это день, а не мгновение в его начале: последний день входит целиком.
  const to = project?.eventEnd
    ? new Date(
        project.eventEnd.getFullYear(),
        project.eventEnd.getMonth(),
        project.eventEnd.getDate() + 1,
      ).getTime()
    : from === null
      ? null
      : from + 24 * 60 * 60 * 1000;
  const inDates = (asset: DeviceAsset) => {
    if (from === null || to === null) return true;
    const at = new Date(asset.createdAt).getTime();
    return at >= from && at <= to;
  };
  const ordered = datesOnly ? assets.filter(inDates) : assets;
  const label = t(LABELS[collection]);
  const changeCollection = (next: DeviceCollection) => {
    allSelected.current = false;
    setCollection(next);
    setMenu(false);
    closePreview();
    selection.clear();
    setDatesOnly(false);
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setDenied(false);
    setAssets([]);
    setCursor(null);
    void (async () => {
      const allowed = await deviceMediaAllowed();
      if (!live) return;
      if (!allowed) {
        setDenied(true);
        setLoading(false);
        return;
      }
      const page = await loadDeviceAssets(undefined, PAGE, collection);
      if (!live) return;
      setAssets(page.assets);
      setCursor(page.next);
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [collection]);

  const loadMore = useCallback(async () => {
    if (loadingMore.current || !cursor || datesOnly) return;
    loadingMore.current = true;
    const asked = collection;
    try {
      const page = await loadDeviceAssets(cursor, PAGE, asked);
      if (collectionRef.current !== asked) return;
      setAssets((was) => [...was, ...page.assets]);
      setCursor(page.next);
    } finally {
      loadingMore.current = false;
    }
  }, [collection, cursor, datesOnly]);

  const localOf = useCallback((asset: DeviceAsset, onProgress?: (progress: number) => void) => {
    const cached = resolved.current.get(asset.id);
    if (cached) return Promise.resolve(cached);
    const running = resolving.current.get(asset.id);
    if (running) return running;
    const promise = resolveDeviceAsset(asset.id, onProgress)
      .then((local) => {
        resolved.current.set(asset.id, local);
        return local;
      })
      .finally(() => {
        resolving.current.delete(asset.id);
      });
    resolving.current.set(asset.id, promise);
    return promise;
  }, []);

  const loadRange = async () => {
    if (from === null || loadingRange.current) return;
    loadingRange.current = true;
    const asked = collection;
    const last = to ?? from + 24 * 60 * 60 * 1000;
    const dates = { after: from - 1, before: last + 1 };
    const all: DeviceAsset[] = [];
    const seen = new Set<string>();
    let next: string | undefined;
    try {
      do {
        const page = await loadDeviceAssets(next, RANGE_PAGE, asked, dates);
        if (collectionRef.current !== asked) return;
        for (const asset of page.assets) {
          if (!seen.has(asset.id)) {
            seen.add(asset.id);
            all.push(asset);
          }
        }
        next = page.next ?? undefined;
      } while (next);
    } finally {
      loadingRange.current = false;
    }
    setAssets(all);
    setCursor(null);
    setDatesOnly(true);
  };

  const selectAll = () => {
    allSelected.current = true;
    setSelecting(true);
    // Выбираем всё за даты воспоминания, что проходит текущие фильтры.
    const picked = visible.filter(inDates);
    selection.replace(picked.map((asset) => asset.id));
  };

  const askContribution = (auto: boolean) => {
    const projectId = id as ProjectId;
    if (auto) {
      void setContribution(projectId, 'done').catch(() => undefined);
      return;
    }
    // Вопрос живёт в верхней плашке воспоминания, а не отдельным алертом.
    promptContribution(projectId);
  };

  const confirm = () => {
    if (selection.ids.size === 0 || !id || busy.current) return;
    busy.current = true;
    const projectId = id as ProjectId;
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    // Отправляем от старых к новым: к моменту, когда дойдёт очередь, новые кадры не повиснут
    // в очереди позади уже устаревших.
    const chosen = selection.list
      .flatMap((assetId) => byId.get(assetId) ?? [])
      .sort(
        (left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime(),
      );
    // Плитки и возврат — сразу, из данных медиатеки; чтение файлов, место и проверка дублей
    // идут фоном, уже в галерее воспоминания.
    beginUploadSession(projectId, chosen.length);
    const reserved = reserveUploads(
      projectId,
      chosen.map((asset) => ({
        assetId: asset.id,
        previewUri: asset.uri,
        fileName: asset.fileName,
        kind: asset.kind,
        capturedAt: asset.createdAt,
        durationSeconds: asset.kind === 'video' ? asset.duration : null,
      })),
    );
    const allPicked = allSelected.current;
    goBack(router);
    askContribution(allPicked);
    void (async () => {
      try {
        // Дубли ищем по всему набору воспоминания: тянем его параллельно чтению файлов.
        const allPromise = refreshGalleryAll(projectId).catch(() => galleryState(projectId).items);
        // Уже загруженные кадры, сгруппированные по размеру файла: дешёвая проверка на дубль.
        // Сверяем весь набор воспоминания, а не только страницу, которую успели загрузить.
        let known: Map<number, Item[]> | null = null;
        const knownItems = async (): Promise<Map<number, Item[]>> => {
          if (known) return known;
          const map = new Map<number, Item[]>();
          for (const item of await allPromise) {
            const list = map.get(item.media.bytes);
            if (list) list.push(item);
            else map.set(item.media.bytes, [item]);
          }
          known = map;
          return map;
        };
        const looksSame = (items: Item[], entry: Resolved): boolean =>
          items.some((item) => {
            if (item.kind !== entry.kind) return false;
            const dims = item.media.meta.dimensions;
            if (!dims || entry.width <= 0 || entry.height <= 0) return false;
            const direct = dims.width === entry.width && dims.height === entry.height;
            const rotated = dims.width === entry.height && dims.height === entry.width;
            if (!direct && !rotated) return false;
            if (entry.kind === 'video') {
              const duration = item.media.meta.duration;
              if (duration === null || entry.durationSeconds === null) return false;
              if (Math.abs(duration - entry.durationSeconds) > 1.5) return false;
            }
            return true;
          });
        const settled = new Set<string>();
        const handled = new Set<number>();
        let budget = availableRef.current;
        let aborted = false;
        const entries: (Resolved | null)[] = new Array(chosen.length).fill(null);
        // Место спрашиваем по одному разу; дубли и чтение при этом идут параллельно.
        let budgetChain: Promise<void> = Promise.resolve();
        const withBudget = <T,>(task: () => Promise<T>): Promise<T> => {
          const run = budgetChain.then(task, task);
          budgetChain = run.then(
            () => undefined,
            () => undefined,
          );
          return run;
        };
        const take = async (at: number, entry: Resolved): Promise<void> => {
          const slot = reserved[at];
          if (!slot) return;
          try {
            if (aborted) return;
            const bySize = await knownItems();
            if (aborted) return;
            // Тот же размер, пропорции и длительность — скорее всего, кадр уже здесь.
            const candidates = bySize.get(entry.sizeBytes);
            if (candidates && looksSame(candidates, entry)) {
              if (
                markSuspected(slot.localId, {
                  uri: entry.uri,
                  previewUri: entry.previewUri,
                  fileName: entry.fileName,
                  kind: entry.kind,
                  sizeBytes: entry.sizeBytes,
                  capturedAt: entry.capturedAt,
                  durationSeconds: entry.durationSeconds,
                })
              ) {
                settled.add(slot.localId);
              }
              return;
            }
            const stopped = await withBudget(async () => {
              if (aborted) return true;
              if (budget === null || entry.sizeBytes <= budget) {
                if (budget !== null) budget -= entry.sizeBytes;
                return false;
              }
              // Недостающее место спрашиваем сразу, не дожидаясь чтения всего набора:
              // ещё не прочитанные файлы оцениваем по средней величине уже прочитанных.
              const remaining = entries.reduce(
                (sum, one, index) => (handled.has(index) ? sum : sum + (one?.sizeBytes ?? 0)),
                0,
              );
              const resolved = entries.filter((one): one is Resolved => one !== null);
              const average =
                resolved.length > 0
                  ? resolved.reduce((sum, one) => sum + one.sizeBytes, 0) / resolved.length
                  : entry.sizeBytes;
              const unread = entries.reduce(
                (count, one, index) => (handled.has(index) || one !== null ? count : count + 1),
                0,
              );
              const missing = remaining + average * unread - budget;
              if (missing <= 0) {
                budget -= entry.sizeBytes;
                return false;
              }
              const shared = await new Promise<number | null>((resolve) => {
                offerStorage(
                  projectId,
                  missing,
                  (amount) => resolve(amount),
                  () => resolve(null),
                );
              });
              if (shared === null) {
                aborted = true;
                return true;
              }
              budget = (budget ?? 0) + shared;
              availableRef.current = (availableRef.current ?? 0) + shared;
              budget -= entry.sizeBytes;
              return false;
            });
            if (stopped) return;
            if (
              fillUpload(slot.localId, {
                uri: entry.uri,
                fileName: entry.fileName,
                kind: entry.kind,
                sizeBytes: entry.sizeBytes,
                capturedAt: entry.capturedAt,
                durationSeconds: entry.durationSeconds,
              })
            ) {
              settled.add(slot.localId);
            }
          } finally {
            handled.add(at);
          }
        };
        // Файлы читаются и проверяются параллельно; отправка сама возьмёт их по порядку дат.
        let next = 0;
        const tasks: Promise<void>[] = [];
        const workers = Array.from({ length: Math.min(6, chosen.length) }, async () => {
          for (;;) {
            if (aborted) return;
            const at = next++;
            if (at >= chosen.length) return;
            const asset = chosen[at];
            const slot = reserved[at];
            if (asset && slot) void prepareUploadPreview(slot.localId, asset.uri, asset.kind);
            if (asset?.kind === 'video' && Platform.OS === 'ios') {
              let cloud = false;
              try {
                cloud = await deviceAssetInCloud(asset.id);
              } catch {
                cloud = false;
              }
              if (cloud) {
                try {
                  const started = await startAssetStream(asset.id, asset.fileName);
                  if (
                    slot &&
                    startStreamUpload(slot.localId, {
                      assetId: asset.id,
                      streamId: started.id,
                      uri: started.uri,
                      fileName: asset.fileName,
                      kind: asset.kind,
                      capturedAt: asset.createdAt,
                      durationSeconds: asset.duration,
                    })
                  ) {
                    settled.add(slot.localId);
                    handled.add(at);
                    continue;
                  }
                  cancelAssetStream(started.id);
                  continue;
                } catch (error) {
                  console.warn(
                    `streaming the video ${asset.fileName} failed, falling back:`,
                    error,
                  );
                }
              }
            }
            let entry: Resolved | null = null;
            if (asset) {
              try {
                const local = await localOf(asset, (progress) => {
                  if (slot) noteDownloadProgress(slot.localId, progress);
                });
                entry = {
                  uri: local.uri,
                  previewUri: local.previewUri,
                  fileName: local.fileName,
                  kind: local.kind,
                  sizeBytes: local.sizeBytes,
                  width: asset.width,
                  height: asset.height,
                  capturedAt: local.capturedAt,
                  durationSeconds: local.durationSeconds,
                };
                if (slot) void prepareUploadPreview(slot.localId, local.uri, local.kind);
              } catch {
                entry = null;
              }
            }
            if (aborted) return;
            if (!entry) {
              if (slot) {
                markPrepareFailed(slot.localId, 'read');
                settled.add(slot.localId);
              }
              handled.add(at);
              continue;
            }
            entries[at] = entry;
            tasks.push(
              take(at, entry).catch((error) => {
                console.warn(`preparing ${asset.fileName} failed:`, error);
                if (slot) {
                  markPrepareFailed(slot.localId, 'read');
                  settled.add(slot.localId);
                }
              }),
            );
          }
        });
        await Promise.all(workers);
        await Promise.allSettled(tasks);
        // Отменённые и не дошедшие до разбора плитки убираем; подготовленные и с ошибкой остаются.
        removeUploads(
          reserved.filter((slot) => !settled.has(slot.localId)).map((slot) => slot.localId),
        );
        settleUploadSession(projectId);
      } catch (error) {
        console.warn(`preparing picked files failed:`, error);
        for (const slot of reserved) markPrepareFailed(slot.localId, 'read');
        settleUploadSession(projectId);
      }
    })();
  };

  const visible = useMemo(() => {
    const filtered = ordered.filter((asset) => {
      if (filters.kinds.length > 0 && !filters.kinds.includes(asset.kind)) return false;
      if (filters.orientations.length > 0 && asset.width && asset.height) {
        const vertical = asset.height >= asset.width;
        if (!filters.orientations.includes(vertical ? 'vertical' : 'horizontal')) return false;
      }
      return true;
    });
    return filters.sort === 'new' ? [...filtered].reverse() : filtered;
  }, [filters, ordered]);

  const photos = useMemo<Photo[]>(
    () =>
      visible.map((asset) => ({
        ...deviceTileOf(asset),
        selected: selection.has(asset.id),
      })),
    [selection, visible],
  );

  const viewerPhotos = useMemo(() => visible.map(deviceViewerOf), [visible]);

  const actionLabel = selection.ids.size
    ? t('picker.addCount', { count: selection.ids.size })
    : datesOnly
      ? t('picker.selectAll')
      : t('picker.dates');

  const primaryPress = () => {
    if (selection.ids.size > 0) void confirm();
    else if (datesOnly) selectAll();
    else void loadRange();
  };

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: preview === null }} />
      <View style={styles.root}>
        <View style={styles.fill}>
          {denied ? (
            <View style={styles.centre}>
              <ImageOff size={40} color={color.muted} />
              <Text role="body" tone="muted">
                {t('picker.denied')}
              </Text>
              <Button
                label={t('picker.settings')}
                variant="secondary"
                wide={false}
                onPress={() => void Linking.openSettings()}
              />
            </View>
          ) : loading ? (
            <GallerySkeleton top={insets.top + 60} bottom={insets.bottom + 76} />
          ) : ordered.length === 0 ? (
            <View style={[styles.centre, { paddingTop: insets.top + 60 }]}>
              <Text role="body" tone="muted">
                {t(collection === 'favorites' ? 'picker.emptyFavorites' : 'picker.emptyAll')}
              </Text>
            </View>
          ) : (
            <GalleryScreen
              key={collection}
              photos={photos}
              viewerPhotos={viewerPhotos}
              viewer={preview}
              onOpen={openPreview}
              onClose={closePreview}
              onCloseStart={() => setClosingPreview(true)}
              onIndex={onIndex}
              measureRef={measureTile}
              onSelect={(index, selected) => {
                const asset = visible[index];
                if (!asset) return;
                if (selected) selection.select(asset.id);
                else selection.deselect(asset.id);
              }}
              selection={selection}
              hud={{
                primary: {
                  kind: 'single',
                  label: actionLabel,
                  onPress: primaryPress,
                },
                keepPrimary: true,
                rightButtons: 1,
                selecting,
                canSelect: true,
                onSelectingChange: (next) => {
                  setSelecting(next);
                  if (!next) {
                    allSelected.current = false;
                    selection.clear();
                  }
                },
                filters,
                onFiltersChange: setFilters,
                filterFields: { labels: false, uploaders: false, duplicates: false },
                bottom: insets.bottom + space.s3,
              }}
              padding={{ top: insets.top + 60, bottom: insets.bottom + 76 }}
              onLoadMore={() => void loadMore()}
            />
          )}
        </View>
        <GalleryLayer hidden={preview !== null && !closingPreview}>
          <BlurBar edge="top" style={styles.top}>
            <BackButton label={t('action.back')} onPress={() => goBack(router)} />
            <View style={styles.headCentre}>
              <Pressable
                onPress={() => setMenu((was) => !was)}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={({ pressed }) => [
                  styles.title,
                  { backgroundColor: color.surface, borderColor: color.line },
                  pressed && !reduced ? PRESS : null,
                ]}
              >
                <Text role="barTitle">{label}</Text>
                <ChevronDown size={18} color={color.paper} />
              </Pressable>
            </View>
            <IconButton
              icon={X}
              label={t('picker.clear')}
              tone="surface"
              size={44}
              on={selection.ids.size > 0 || datesOnly}
              onPress={() => {
                allSelected.current = false;
                if (selection.ids.size > 0) selection.clear();
                else if (datesOnly) setDatesOnly(false);
              }}
            />
          </BlurBar>
          {menu ? (
            <>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} />
              <View
                style={[
                  styles.menu,
                  {
                    top: insets.top + 56,
                    left: (width - 240) / 2,
                    backgroundColor: color.surface,
                    borderColor: color.line,
                  },
                ]}
              >
                {COLLECTIONS.map((item) => (
                  <Pressable
                    key={item}
                    onPress={() => changeCollection(item)}
                    accessibilityRole="button"
                    style={styles.option}
                  >
                    <Text role="row" tone={item === collection ? 'paper' : 'muted'}>
                      {t(LABELS[item])}
                    </Text>
                    {item === collection ? <Check size={18} color={color.accent} /> : null}
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
        </GalleryLayer>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    paddingHorizontal: space.s4,
    minHeight: 44,
  },
  headCentre: {
    flex: 1,
    alignItems: 'center',
  },
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 44,
    paddingHorizontal: space.s3,
    borderWidth: 1,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  menu: {
    position: 'absolute',
    width: 240,
    borderRadius: radius.card,
    borderWidth: 1,
    paddingVertical: space.s1,
    zIndex: 30,
    overflow: 'hidden',
  },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.s4,
  },
  fill: { flex: 1 },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s3,
    paddingHorizontal: space.s6,
  },
});
