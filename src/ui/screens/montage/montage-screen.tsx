import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  BookOpen,
  ChevronRight,
  Clock,
  Coins,
  Gauge,
  Play,
  RectangleHorizontal,
  RectangleVertical,
  TriangleExclamationPoint,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  loadGallery,
  loadLibrarySongs,
  loadMontages,
  loadMovies,
  loadProjectSongs,
  loadProjects,
  retryMontage,
} from '@/functionality';
import {
  itemThumb,
  montageItemIds,
  montageItems,
  montageRunning,
  montageStage,
  movieOfMontage,
  songPool,
} from '@/models';
import type { ProjectId } from '@/types/id';
import { MontageBackdrop } from '@/ui/components/montage/movie-blocks';
import { Facts, MusicCard, PromptCard } from '@/ui/components/montage/order/blocks';
import { montageTiming, stageLabel } from '@/ui/components/montage/stages';
import { MovieViewer } from '@/ui/components/movie/movie-viewer';
import { duration, moneyNumber, time } from '@/ui/format';
import {
  useGallery,
  useLibrarySongs,
  useMontagePolling,
  useMontages,
  useMovies,
  useProjectCard,
  useProjectSongs,
} from '@/ui/hooks';
import { Board } from '@/ui/kit/chrome/bars';
import { ActionBar } from '@/ui/kit/controls/action-bar';
import { Button, IconButton } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Empty } from '@/ui/kit/display/empty';
import { Card } from '@/ui/kit/primitives/card';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { BackBar } from '@/ui/screens/chrome';
import { radius, space, useTheme } from '@/ui/theme';

export default function MontageScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  const { id, montageId } = useLocalSearchParams<{ id: string; montageId: string }>();
  const projectId = id as ProjectId;
  const project = useProjectCard(projectId);
  const montages = useMontages(projectId);
  const movies = useMovies(projectId);
  const gallery = useGallery(projectId);
  const projectSongs = useProjectSongs(projectId);
  const library = useLibrarySongs();
  const montage = montages.items.find((entry) => entry.id === montageId);
  const running = montageRunning(montage);
  useMontagePolling(projectId, running);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const fetchedMovie = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewingMovie, setViewingMovie] = useState<string | null>(null);
  const [bounds, setBounds] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void loadProjects();
    void loadMontages(projectId).catch(() => undefined);
    void loadMovies(projectId).catch(() => undefined);
    void loadGallery(projectId);
    void loadProjectSongs(projectId).catch(() => undefined);
    void loadLibrarySongs().catch(() => undefined);
  }, [projectId]);

  const movie =
    montage && montage.status === 'done' ? movieOfMontage(movies.items, montage.id) : undefined;
  const movieId = movie?.id ?? null;

  useEffect(() => {
    if (montage?.status !== 'done' || fetchedMovie.current) return;
    fetchedMovie.current = true;
    void loadMovies(projectId, true).catch(() => undefined);
  }, [montage?.status, projectId]);

  const journal = () =>
    router.navigate({
      pathname: '/project/[id]/montage/[montageId]/journal',
      params: { id: projectId, montageId },
    });

  const heading =
    montage?.manifest.preparationConfig?.name?.trim() || project?.title || t('montage.waiting');

  const bar = (
    <BackBar
      title={heading}
      right={
        <IconButton
          icon={BookOpen}
          label={t('montage.journal.title')}
          tone="surface"
          size={44}
          onPress={journal}
        />
      }
    />
  );

  const refresh = () =>
    Promise.allSettled([
      loadProjects(true),
      loadMontages(projectId, true),
      loadMovies(projectId, true),
      loadGallery(projectId, true),
      loadProjectSongs(projectId, true),
      loadLibrarySongs(true),
    ]);

  if (!montage) {
    return (
      <Board bar={bar} refresh={refresh}>
        {montages.status === 'ready' ? <Empty sign="dashed" title={t('montage.notFound')} /> : null}
      </Board>
    );
  }

  const settings = montage.manifest.preparationConfig;
  const ids = montageItemIds(montage);
  const chosen = montageItems(montage, gallery.items);
  const songs = songPool(projectSongs.items, library.items);
  const music = (settings?.musicIds ?? []).flatMap((mediaId) => {
    const song = songs.find((entry) => entry.originalId === mediaId);
    return song ? [{ name: song.name, author: song.author, coverUrl: song.coverUrl }] : [];
  });
  const frames = chosen.map(itemThumb).filter((source): source is string => Boolean(source));
  const failed = montage.status === 'failed';
  const done = montage.status === 'done';
  const watch = done && movieId ? () => setViewingMovie(movieId) : undefined;
  const timing = montageTiming(montage, now);
  const wide = settings ? settings.dimensions.width >= settings.dimensions.height : false;
  const level = settings?.level;
  const levelLabel =
    level === 'low'
      ? t('montage.order.levelLow')
      : level === 'medium'
        ? t('montage.order.levelMedium')
        : level === 'high'
          ? t('montage.order.levelHigh')
          : '—';
  const spent = montage.charge?.actual == null ? '—' : moneyNumber(montage.charge.actual);
  const material = () =>
    router.navigate({
      pathname: '/project/[id]/montage/[montageId]/material',
      params: { id: projectId, montageId },
    });

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await retryMontage(projectId, montage.id);
      await loadMontages(projectId, true);
    } catch {
      setError(t('montage.order.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ gestureEnabled: viewingMovie === null }} />
      <Board bar={bar} body={{ paddingBottom: insets.bottom + 100 }} refresh={refresh}>
        <View style={styles.body}>
          <View style={[styles.poster, { backgroundColor: color.raise }]}>
            {done && movie?.posterUrl ? (
              <Image
                source={movie.posterUrl}
                group={projectId}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <MontageBackdrop
                frames={frames}
                group={projectId}
                seed={montage.id}
                cycling={!failed && !done}
              />
            )}
            <Pressable
              accessibilityRole={watch ? 'button' : undefined}
              accessibilityLabel={watch ? t('montage.movie.watch') : undefined}
              disabled={!watch}
              onPress={watch}
              style={styles.watchHit}
            >
              {done ? (
                movieId ? (
                  <Play size={36} color={color.onFill} fill={color.onFill} />
                ) : (
                  <CircularSpinner size={44} stroke={3} />
                )
              ) : (
                <>
                  {failed ? (
                    <TriangleExclamationPoint size={40} color={color.danger} />
                  ) : (
                    <CircularSpinner size={44} stroke={3} />
                  )}
                  <Text
                    role="title"
                    tone={frames.length > 0 ? 'onFill' : undefined}
                    style={styles.stage}
                  >
                    {failed ? t('montage.failed') : t(stageLabel(montageStage(montage)))}
                  </Text>
                  {failed && montage.error ? (
                    <Text
                      role="meta"
                      tone={frames.length > 0 ? 'onFill' : 'muted'}
                      numberOfLines={4}
                      style={styles.reason}
                    >
                      {montage.error}
                    </Text>
                  ) : null}
                </>
              )}
            </Pressable>
            {timing.seconds !== null ? (
              <Pressable
                accessibilityRole={timing.toggleable ? 'button' : undefined}
                disabled={!timing.toggleable}
                onPress={() => setBounds((was) => !was)}
                style={styles.timing}
              >
                <Text role="hint" tone="onFill">
                  {bounds && timing.finishedAt
                    ? `${time(timing.startedAt)} - ${time(timing.finishedAt)}`
                    : duration(timing.seconds)}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Facts
            items={[
              { icon: Clock, value: settings ? duration(settings.targetSeconds) : '—' },
              {
                icon: wide ? RectangleHorizontal : RectangleVertical,
                value: settings ? (wide ? '16:9' : '9:16') : '—',
              },
              { icon: Coins, value: spent },
              { icon: Gauge, value: levelLabel },
            ]}
          />
          <MusicCard songs={music} />
          <PromptCard prompt={settings?.prompt ?? null} />
          <Card onPress={material} label={t('montage.movie.materialTitle')} style={styles.material}>
            <Text role="row" style={styles.materialText}>
              {t('montage.movie.material', { count: ids.length })}
            </Text>
            <ChevronRight size={18} color={color.muted} />
          </Card>
          {error ? (
            <Text role="body" tone="danger">
              {error}
            </Text>
          ) : null}
        </View>
      </Board>
      <ActionBar>
        {failed ? (
          <Button
            label={t('montage.retry')}
            variant="primary"
            disabled={busy}
            onPress={() => void retry()}
          />
        ) : done ? (
          <Button
            label={t('montage.movie.watch')}
            variant="primary"
            disabled={!watch}
            onPress={() => watch?.()}
          />
        ) : (
          <Button
            label={t('montage.journal.open')}
            variant="primary"
            icon={BookOpen}
            onPress={journal}
          />
        )}
      </ActionBar>
      {viewingMovie ? (
        <MovieViewer
          projectId={projectId}
          movieId={viewingMovie}
          onClose={() => setViewingMovie(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  poster: {
    aspectRatio: 16 / 9,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s3,
    paddingHorizontal: space.s5,
    borderRadius: radius.card,
    overflow: 'hidden',
  },
  stage: {
    textAlign: 'center',
  },
  watchHit: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s3,
    paddingHorizontal: space.s5,
  },
  timing: {
    position: 'absolute',
    top: space.s3,
    left: space.s3,
    zIndex: 2,
    paddingHorizontal: space.s2,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  reason: {
    textAlign: 'center',
  },
  body: {
    paddingHorizontal: space.s5,
    paddingTop: space.s4,
    gap: space.s4,
  },
  material: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    padding: space.s3,
  },
  materialText: {
    flex: 1,
  },
});
