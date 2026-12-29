import { useLocalSearchParams } from 'expo-router';
import { type ReactNode, useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadLabels, loadMembers, loadMontages, refreshGalleryAll } from '@/functionality';
import { isDuplicatesLabel, montageItems } from '@/models';
import type { ProjectId } from '@/types/id';
import { filterItems, orderItems } from '@/ui/components/gallery/gallery-filters';
import type { GalleryPrimary } from '@/ui/components/gallery/gallery-hud';
import { useGalleryFilters } from '@/ui/components/gallery/use-gallery-filters';
import { GalleryScreen, useGalleryScreen } from '@/ui/components/media/gallery-screen';
import { useMediaInfo } from '@/ui/components/media/info/media-info';
import type { Photo } from '@/ui/components/media/photo-grid';
import { tileOf, viewerOf } from '@/ui/components/media/photo-item';
import { useGalleryMedia } from '@/ui/gallery-media';
import { useGallerySelection } from '@/ui/gallery-selection';
import { useGallery, useLabels, useMembers, useMontages } from '@/ui/hooks';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { BackBar, Missing } from '@/ui/screens/chrome';
import { space } from '@/ui/theme';

export function MontageFilesScreen({
  title,
  emptyMessage,
  primary,
  children,
}: {
  title: string;
  emptyMessage: string;
  primary: GalleryPrimary;
  children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { id, montageId } = useLocalSearchParams<{ id: string; montageId: string }>();
  const projectId = id as ProjectId;
  const montages = useMontages(projectId);
  const gallery = useGallery(projectId);
  const mediaInfo = useMediaInfo(projectId, gallery.items);
  const labels = useLabels(projectId);
  const members = useMembers(projectId);
  const selection = useGallerySelection<string>();
  const { filters, setFilters } = useGalleryFilters();
  const montage = montages.items.find((entry) => entry.id === montageId);

  useEffect(() => {
    void loadMontages(projectId).catch(() => undefined);
    void refreshGalleryAll(projectId).catch(() => undefined);
    void loadLabels(projectId).catch(() => undefined);
    void loadMembers(projectId).catch(() => undefined);
  }, [projectId]);

  const used = useMemo(() => new Set(montage?.journal.directing?.usedItemIds ?? []), [montage]);
  const duplicatesLabelId = labels.labels.find(isDuplicatesLabel)?.id;
  const items = useMemo(
    () =>
      orderItems(
        montage
          ? filterItems(montageItems(montage, gallery.items), filters, duplicatesLabelId)
          : [],
        filters.sort,
      ),
    [duplicatesLabelId, filters, gallery.items, montage],
  );

  const media = useGalleryMedia(items);
  const photos = useMemo<Photo[]>(
    () =>
      items.map((item) => ({
        ...tileOf(item, media),
        accent: used.has(item.id),
        selected: selection.has(item.id),
      })),
    [items, media, selection, used],
  );
  const viewer = useMemo(() => items.map((item) => viewerOf(item, media)), [items, media]);
  const galleryScreen = useGalleryScreen();

  if (items.length === 0) {
    return <Missing title={title} message={emptyMessage} />;
  }

  return (
    <>
      <GalleryScreen
        photos={photos}
        viewerPhotos={viewer}
        viewer={galleryScreen.viewer}
        onOpen={galleryScreen.onOpen}
        onClose={galleryScreen.onClose}
        onIndex={galleryScreen.onIndex}
        measureRef={galleryScreen.measureTile}
        selection={selection}
        info={mediaInfo}
        hud={{
          primary,
          canSelect: true,
          onSelectingChange: (next) => {
            if (!next) selection.clear();
          },
          filters,
          onFiltersChange: setFilters,
          labels: labels.labels,
          members: members.members,
          bottom: insets.bottom + space.s3,
        }}
        padding={{ top: insets.top + 60, bottom: insets.bottom + 76 }}
        empty={<Missing title={title} message={emptyMessage} />}
        header={
          <BlurBar edge="top" style={styles.head}>
            <BackBar title={title} />
          </BlurBar>
        }
      />
      {children}
    </>
  );
}

const styles = StyleSheet.create({
  head: {
    paddingHorizontal: 0,
  },
});
