import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { refreshGalleryAll, watchAnalysisJobs } from '@/functionality';
import { itemThumb } from '@/models';
import type { ProjectId } from '@/types/id';
import { LoadError } from '@/ui/components/feedback/load-error';
import { orderItems } from '@/ui/components/gallery/gallery-filters';
import { AnalysisRow } from '@/ui/components/media/analysis-row';
import { analysisStatus } from '@/ui/components/media/analysis-status';
import { useAnalysisJobs, useGallery } from '@/ui/hooks';
import { Board } from '@/ui/kit/chrome/bars';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { BackBar } from '@/ui/screens/chrome';
import { space } from '@/ui/theme';

export default function AnalysisJobsScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const list = useRef<FlashListRef<(typeof rows)[number]>>(null);
  const settled = useRef(false);
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = id as ProjectId;
  const gallery = useGallery(projectId);
  const state = useAnalysisJobs(projectId);
  const jobs = state.items;
  const loading =
    state.status === 'idle' ||
    state.status === 'loading' ||
    (gallery.status === 'loading' && gallery.items.length === 0);

  useEffect(() => {
    settled.current = false;
    void refreshGalleryAll(projectId).catch(() => undefined);
    return watchAnalysisJobs(projectId);
  }, [projectId]);

  const rows = useMemo(() => {
    const byItem = new Map(jobs.map((job) => [job.itemId, job] as const));
    return orderItems(gallery.items, 'new').flatMap((item) => {
      const job = byItem.get(item.id);
      return job ? [{ item, job }] : [];
    });
  }, [gallery.items, jobs]);

  const bar = <BackBar title={t('montage.analysisTitle')} />;

  if (loading) {
    return (
      <View style={styles.root}>
        <Board bar={bar}>
          <View style={styles.centre}>
            <CircularSpinner size={32} />
          </View>
        </Board>
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.root}>
        <Board bar={bar}>
          <LoadError onRetry={() => void refreshGalleryAll(projectId).catch(() => undefined)} />
        </Board>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlashList
        ref={list}
        data={rows}
        keyExtractor={(row) => row.item.id}
        renderItem={({ item }) => (
          <View style={styles.cell}>
            <AnalysisRow
              source={itemThumb(item.item)}
              group={item.item.projectId}
              analysis={item.job.analysis}
              status={analysisStatus(item.job)}
              error={item.job.error}
            />
          </View>
        )}
        style={styles.list}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 60, paddingBottom: insets.bottom + space.s4 },
        ]}
        onContentSizeChange={() => {
          if (settled.current || rows.length === 0) return;
          settled.current = true;
          requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false }));
        }}
      />
      <BlurBar edge="top" style={styles.top}>
        {bar}
      </BlurBar>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centre: {
    alignItems: 'center',
    paddingVertical: space.s7,
  },
  list: {
    flex: 1,
  },
  content: {
    paddingHorizontal: space.s5,
  },
  top: {
    paddingHorizontal: 0,
  },
  cell: {
    paddingBottom: space.s4,
  },
});
