import { BlurView } from 'expo-blur';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronDown, ImageOff, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  beginUploadSession,
  type DeviceAsset,
  type DeviceCollection,
  deviceMediaAllowed,
  fillUpload,
  galleryState,
  loadDeviceAssets,
  loadProjects,
  removeUpload,
  reserveUploads,
  resolveDeviceAsset,
  setContribution,
  settleUploadSession,
  suspectUpload,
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
import { useProjectCard, useUploads } from '@/ui/hooks';
import { NoticeBanner } from '@/ui/kit/chrome/banner';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { BackButton, Button, IconButton } from '@/ui/kit/controls/button';
import { Glass } from '@/ui/kit/primitives/glass';
import { Text } from '@/ui/kit/primitives/text';
import { offerStorage } from '@/ui/storage-offer';
import { radius, space, useTheme } from '@/ui/theme';

const PAGE = 60;

type Resolved = {
  localId: string;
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

const COLLECTIONS = [
  'all',
  'favorites',
  'videos',
  'photos',
] as const satisfies readonly DeviceCollection[];

const LABELS = {
  all: 'picker.all',
  favorites: 'picker.favorites',
  videos: 'picker.videos',
  photos: 'picker.photos',
} as const;

export default function PickScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProjectCard(id as ProjectId);
  const uploads = useUploads();
  const { color, name, shadow } = useTheme();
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
  const [storageWarning, setStorageWarning] = useState(0);
  const selectedRef = useRef<ReadonlySet<string>>(selection.ids);
  selectedRef.current = selection.ids;
  const sizes = useRef<Record<string, number>>({});
  const resolved = useRef(new Map<string, Awaited<ReturnType<typeof resolveDeviceAsset>>>());
  const resolving = useRef(
    new Map<string, Promise<Awaited<ReturnType<typeof resolveDeviceAsset>>>>(),
  );
  const measureQueue = useRef<Promise<void>>(Promise.resolve());
  const reserved = uploads.items
    .filter((upload) => upload.projectId === (id as ProjectId))
    .reduce((sum, upload) => sum + upload.sizeBytes, 0);
  const available = project
    ? Math.max(0, project.consumables.storage.total - project.consumables.storage.used - reserved)
    : null;
  const availableRef = useRef(available);
  availableRef.current = available;
  const from = project?.eventStart ? project.eventStart.getTime() : null;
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

  const localOf = useCallback((asset: DeviceAsset) => {
    const cached = resolved.current.get(asset.id);
    if (cached) return Promise.resolve(cached);
    const running = resolving.current.get(asset.id);
    if (running) return running;
    const promise = resolveDeviceAsset(asset.id)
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

  const measure = useCallback(
    (asset: DeviceAsset) => {
      measureQueue.current = measureQueue.current
        .then(() => localOf(asset))
        .then((local) => {
          const next = { ...sizes.current, [asset.id]: local.sizeBytes };
          sizes.current = next;
          const total = [...selectedRef.current].reduce((sum, id) => sum + (next[id] ?? 0), 0);
          const limit = availableRef.current;
          if (limit !== null && total > limit) {
            selection.deselect(asset.id);
            setStorageWarning((value) => value + 1);
          }
        })
        .catch(() => undefined);
    },
    [localOf],
  );

  useEffect(() => {
    if (storageWarning === 0) return;
    const timer = setTimeout(() => setStorageWarning(0), 4000);
    return () => clearTimeout(timer);
  }, [storageWarning]);

  const toggle = (asset: DeviceAsset) => {
    if (selectedRef.current.has(asset.id)) {
      selection.deselect(asset.id);
      return;
    }
    const known = sizes.current[asset.id];
    const limit = availableRef.current;
    if (known !== undefined && limit !== null) {
      const total = [...selectedRef.current].reduce((sum, id) => sum + (sizes.current[id] ?? 0), 0);
      if (total + known > limit) {
        setStorageWarning((value) => value + 1);
        offerStorage(id as ProjectId, total + known - limit, (shared) => {
          availableRef.current = (availableRef.current ?? 0) + shared;
          selection.select(asset.id);
          measure(asset);
        });
        return;
      }
    }
    selection.select(asset.id);
    if (known === undefined) measure(asset);
  };

  const loadRange = async () => {
    if (from === null || loadingRange.current) return;
    loadingRange.current = true;
    const all: DeviceAsset[] = [...assets];
    const seen = new Set(all.map((asset) => asset.id));
    const asked = collection;
    let next = cursor;
    try {
      while (next) {
        const page = await loadDeviceAssets(next, PAGE, asked);
        if (collectionRef.current !== asked) return;
        for (const asset of page.assets) {
          if (!seen.has(asset.id)) {
            seen.add(asset.id);
            all.push(asset);
          }
        }
        next = page.next;
        const oldest = page.assets[page.assets.length - 1];
        if (!oldest || new Date(oldest.createdAt).getTime() < from) break;
      }
    } finally {
      loadingRange.current = false;
    }
    setAssets(all);
    setCursor(next);
    setDatesOnly(true);
    requestAnimationFrame(() => measureTile.current?.(0, () => undefined));
  };

  const selectAll = () => {
    allSelected.current = true;
    setSelecting(true);
    const picked = ordered.filter(inDates);
    selection.replace(picked.map((asset) => asset.id));
    if (picked.length > 0) {
      requestAnimationFrame(() => measureTile.current?.(0, () => undefined));
    }
  };

  const askContribution = (auto: boolean) => {
    const projectId = id as ProjectId;
    if (auto) {
      void setContribution(projectId, 'done').catch(() => undefined);
      return;
    }
    Alert.alert(t('picker.contributionTitle'), t('picker.contributionMessage'), [
      {
        text: t('members.moreComing'),
        onPress: () => void setContribution(projectId, 'more_coming').catch(() => undefined),
      },
      {
        text: t('members.done'),
        onPress: () => void setContribution(projectId, 'done').catch(() => undefined),
      },
    ]);
  };

  const confirm = async () => {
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
    // Счёт начинается с числа выбранных; уменьшится, только если что-то не пойдёт в отправку.
    beginUploadSession(projectId, chosen.length);
    // Плитки появляются сразу, ещё до того, как о файлах прочитаны сведения.
    const reserved = reserveUploads(
      projectId,
      chosen.map((asset) => ({
        previewUri: asset.uri,
        fileName: asset.fileName,
        kind: asset.kind,
        capturedAt: asset.createdAt,
        durationSeconds: asset.kind === 'video' ? asset.duration : null,
      })),
    );
    goBack(router);
    const filled = new Set<string>();
    // Уже загруженные кадры, сгруппированные по размеру файла: дешёвая проверка на дубль.
    const known = new Map<number, Item[]>();
    if (galleryState(projectId).status === 'ready') {
      for (const item of galleryState(projectId).items) {
        const list = known.get(item.media.bytes);
        if (list) list.push(item);
        else known.set(item.media.bytes, [item]);
      }
    }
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
    try {
      // Сведения о всём наборе читаем параллельно; после этого плитки готовы к отправке.
      const entries: (Resolved | null)[] = new Array(chosen.length).fill(null);
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(6, chosen.length) }, async () => {
          for (;;) {
            const at = next++;
            if (at >= chosen.length) return;
            const asset = chosen[at];
            const slot = reserved[at];
            if (!asset || !slot) continue;
            const local = await localOf(asset);
            entries[at] = {
              localId: slot.localId,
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
          }
        }),
      );

      const askShare = (missing: number): Promise<number | null> =>
        new Promise((resolve) => {
          offerStorage(
            projectId,
            missing,
            (shared) => resolve(shared),
            () => resolve(null),
          );
        });

      let budget = availableRef.current;
      for (let at = 0; at < entries.length; at += 1) {
        const entry = entries[at];
        if (!entry) continue;
        // Тот же размер, пропорции и длительность — скорее всего, кадр уже здесь.
        const candidates = known.get(entry.sizeBytes);
        if (candidates && looksSame(candidates, entry)) {
          suspectUpload(entry.localId, {
            projectId,
            fileName: entry.fileName,
            kind: entry.kind,
            file: {
              uri: entry.uri,
              previewUri: entry.previewUri,
              fileName: entry.fileName,
              kind: entry.kind,
              sizeBytes: entry.sizeBytes,
              capturedAt: entry.capturedAt,
              durationSeconds: entry.durationSeconds,
            },
          });
          continue;
        }
        if (budget !== null && entry.sizeBytes > budget) {
          let missing = entry.sizeBytes - budget;
          for (let rest = at + 1; rest < entries.length; rest += 1) {
            missing += entries[rest]?.sizeBytes ?? 0;
          }
          const shared = await askShare(missing);
          if (shared === null) break;
          budget += shared;
        }
        if (budget !== null) budget -= entry.sizeBytes;
        if (
          fillUpload(entry.localId, {
            uri: entry.uri,
            fileName: entry.fileName,
            kind: entry.kind,
            sizeBytes: entry.sizeBytes,
            capturedAt: entry.capturedAt,
            durationSeconds: entry.durationSeconds,
          })
        ) {
          filled.add(entry.localId);
        }
      }
      // Плитки, до которых разбор не дошёл или которые отменили, убираем из галереи.
      for (const slot of reserved) {
        if (!filled.has(slot.localId)) removeUpload(slot.localId);
      }
      settleUploadSession(projectId);
      askContribution(allSelected.current);
    } catch {
      for (const slot of reserved) {
        if (!filled.has(slot.localId)) removeUpload(slot.localId);
      }
      settleUploadSession(projectId);
      Alert.alert(t('picker.checkFailed'));
    }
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
    return filters.sort === 'old' ? [...filtered].reverse() : filtered;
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
          ) : ordered.length === 0 ? null : (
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
              onSelect={(index) => {
                const asset = visible[index];
                if (asset) toggle(asset);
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
                filterFields: { labels: false, uploaders: false },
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
                style={[
                  styles.title,
                  {
                    backgroundColor: color.glassFill,
                    borderColor: color.glassEdge,
                    boxShadow: shadow.glass,
                  },
                ]}
              >
                <BlurView
                  intensity={24}
                  tint={name === 'dark' ? 'dark' : 'light'}
                  pointerEvents="none"
                  style={StyleSheet.absoluteFill}
                />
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
          {storageWarning > 0 ? (
            <NoticeBanner top={insets.top + 60} text={t('picker.storageExceeded')} />
          ) : null}
          {menu ? (
            <>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} />
              <Glass
                style={[
                  styles.menu,
                  {
                    top: insets.top + 56,
                    left: (width - 240) / 2,
                  },
                ]}
              >
                {COLLECTIONS.map((item) => (
                  <Pressable
                    key={item}
                    onPress={() => {
                      allSelected.current = false;
                      setCollection(item);
                      setMenu(false);
                      closePreview();
                      selection.clear();
                      setDatesOnly(false);
                    }}
                    style={styles.option}
                  >
                    <Text role="row" tone={item === collection ? 'paper' : 'muted'}>
                      {t(LABELS[item])}
                    </Text>
                    {item === collection ? <Check size={18} color={color.accent} /> : null}
                  </Pressable>
                ))}
              </Glass>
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
    paddingVertical: space.s1,
    zIndex: 30,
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
