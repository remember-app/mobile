import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadMontages, loadMovies, loadProjects } from '@/functionality';
import { movieOfMontage } from '@/models';
import type { ProjectId } from '@/types/id';
import { LoadError } from '@/ui/components/feedback/load-error';
import { MontageCard, openMontage } from '@/ui/components/montage/montage-card';
import { MovieViewer } from '@/ui/components/movie/movie-viewer';
import { useMontages, useMovies, useProjectCard } from '@/ui/hooks';
import { ScreenLogoButton } from '@/ui/kit/chrome/backdrop';
import { Board, pageBody } from '@/ui/kit/chrome/bars';
import { ActionBar } from '@/ui/kit/controls/action-bar';
import { Button, IconButton } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { BackBar } from '@/ui/screens/chrome';
import { space } from '@/ui/theme';

type TransitionGuard = {
  addListener: (
    event: 'transitionEnd',
    listener: (event: { data?: { closing?: boolean } }) => void,
  ) => () => void;
};

export default function MoviesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation() as unknown as TransitionGuard;
  const insets = useSafeAreaInsets();
  const { id, movieId: requestedMovieId } = useLocalSearchParams<{
    id: string;
    movieId?: string;
  }>();
  const projectId = id as ProjectId;
  const project = useProjectCard(projectId);
  const montages = useMontages(projectId);
  const movies = useMovies(projectId);
  const admin = project?.myRole === 'admin';
  const hasFilm = movies.items.length > 0 || montages.items.length > 0;
  const [viewing, setViewing] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);
  const openedRequest = useRef<string | null>(null);

  useEffect(() => {
    void loadProjects();
    void loadMontages(projectId).catch(() => undefined);
    void loadMovies(projectId).catch(() => undefined);
  }, [projectId]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('transitionEnd', (event) => {
      if (!event.data?.closing) setEntered(true);
    });
    // Если событие перехода не пришло (экран открыт без анимации), всё равно открываем.
    const timer = setTimeout(() => setEntered(true), 360);
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [navigation]);

  useEffect(() => {
    if (!entered || !requestedMovieId || openedRequest.current === requestedMovieId) return;
    if (!movies.items.some((entry) => entry.id === requestedMovieId)) return;
    openedRequest.current = requestedMovieId;
    setViewing(requestedMovieId);
  }, [entered, movies.items, requestedMovieId]);

  const create = () =>
    router.navigate({ pathname: '/project/[id]/new-montage', params: { id: projectId } });
  const loading = montages.status === 'loading' && montages.items.length === 0;

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ gestureEnabled: viewing === null }} />
      <Board
        refresh={() =>
          Promise.allSettled([
            loadProjects(true),
            loadMontages(projectId, true),
            loadMovies(projectId, true),
          ])
        }
        bar={
          <BackBar
            tight
            title={t('montage.title')}
            right={
              admin ? (
                <IconButton
                  icon={Sparkles}
                  label={t('montage.analyze')}
                  tone="surface"
                  size={44}
                  onPress={() =>
                    router.navigate({
                      pathname: '/project/[id]/analyze',
                      params: { id: projectId },
                    })
                  }
                />
              ) : undefined
            }
          />
        }
        body={[pageBody, hasFilm ? { paddingBottom: insets.bottom + 100 } : null]}
      >
        {loading ? (
          <View style={{ paddingVertical: space.s7, alignItems: 'center' }}>
            <CircularSpinner size={32} />
          </View>
        ) : montages.items.length === 0 ? (
          montages.status === 'error' ? (
            <LoadError onRetry={() => void loadMontages(projectId, true)} />
          ) : null
        ) : (
          montages.items.map((montage) => {
            const movie = movieOfMontage(movies.items, montage.id);
            return (
              <MontageCard
                key={montage.id}
                montage={montage}
                movie={movie}
                wide
                onPress={() => {
                  if (montage.status === 'done' && movie) {
                    setViewing(movie.id);
                    return;
                  }
                  openMontage(router, projectId, montage, movie);
                }}
              />
            );
          })
        )}
      </Board>
      {!loading && montages.status !== 'error' && !hasFilm ? (
        <ScreenLogoButton label={t('montage.create')} onPress={create} />
      ) : null}
      {hasFilm ? (
        <ActionBar>
          <Button label={t('montage.create')} variant="primary" onPress={create} />
        </ActionBar>
      ) : null}
      {viewing ? (
        <MovieViewer projectId={projectId} movieId={viewing} onClose={() => setViewing(null)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
