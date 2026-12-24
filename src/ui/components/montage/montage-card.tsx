import type { useRouter } from 'expo-router';
import { TriangleExclamationPoint } from 'lucide-react-native';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { loadGallery } from '@/functionality';
import { cachedUrl, DOWNLOAD_PRIORITY, keepUrl } from '@/integrations/files/media-cache';
import { itemThumb, type Montage, type Movie, montageItems, montageStage } from '@/models';
import type { ProjectId } from '@/types/id';
import { MontageBackdrop } from '@/ui/components/montage/movie-blocks';
import { useGallery } from '@/ui/hooks';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, themed, useTheme } from '@/ui/theme';

import { stageLabel } from './stages';

type AppRouter = ReturnType<typeof useRouter>;

export function openMontage(
  router: AppRouter,
  projectId: ProjectId,
  montage: Montage,
  movie?: Movie,
): void {
  if (montage.status === 'done' && movie) {
    router.navigate({
      pathname: '/project/[id]/movies',
      params: { id: projectId, movieId: movie.id },
    });
    return;
  }
  router.navigate({
    pathname: '/project/[id]/montage/[montageId]',
    params: { id: projectId, montageId: montage.id },
  });
}

export function MontageCard({
  montage,
  movie,
  wide,
  onPress,
}: {
  montage: Montage;
  movie?: Movie;
  wide?: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { color } = useTheme();
  const styles = useStyles();
  const gallery = useGallery(montage.projectId);
  const finished = montage.status === 'done';
  const failed = montage.status === 'failed';
  const poster = finished ? (movie?.posterUrl ?? null) : null;
  const frames = montageItems(montage, gallery.items)
    .map(itemThumb)
    .filter((source): source is string => Boolean(source));

  useEffect(() => {
    if (gallery.items.length === 0) void loadGallery(montage.projectId);
  }, [gallery.items.length, montage.projectId]);

  // Готовый ролик начинаем качать уже с карточки: открытие экрана ролика не ждёт сеть.
  useEffect(() => {
    if (montage.status !== 'done' || !movie) return;
    const playable = movie.previewUrl ?? movie.videoUrl;
    if (!playable || cachedUrl(playable, montage.projectId)) return;
    void keepUrl(playable, montage.projectId, 'misc', DOWNLOAD_PRIORITY.neighbor);
  }, [montage.projectId, montage.status, movie]);

  const label = finished
    ? (movie?.name ?? t('montage.movie.title'))
    : failed
      ? t('montage.failed')
      : t(stageLabel(montageStage(montage)));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.card, wide ? styles.wide : styles.square]}
    >
      {poster ? (
        <Image
          source={poster}
          group={montage.projectId}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      ) : null}
      {finished ? (
        <View pointerEvents="none" style={[styles.shade, styles.shadeBottom]} />
      ) : (
        <>
          <MontageBackdrop
            frames={frames}
            group={montage.projectId}
            seed={montage.id}
            cycling={!failed}
          />
          <View style={styles.status}>
            {failed ? (
              <TriangleExclamationPoint size={wide ? 30 : 22} color={color.danger} />
            ) : (
              <CircularSpinner size={wide ? 30 : 22} stroke={2} />
            )}
          </View>
        </>
      )}
      <View style={[styles.words, wide ? styles.wordsWide : null]}>
        <Text
          role={wide ? 'row' : 'noteSm'}
          tone={poster || frames.length > 0 ? 'onFill' : failed ? 'danger' : 'paper'}
          numberOfLines={wide ? 1 : 2}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const useStyles = themed(({ color }) =>
  StyleSheet.create({
    card: {
      overflow: 'hidden',
      borderRadius: radius.card,
      backgroundColor: color.raise,
    },
    square: { aspectRatio: 1, width: '100%' },
    wide: { aspectRatio: 16 / 9, width: '100%' },
    shade: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: '60%',
    },
    shadeBottom: {
      bottom: 0,
      experimental_backgroundImage: 'linear-gradient(to top, rgba(0,0,0,0.72), rgba(0,0,0,0))',
    },
    status: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    words: {
      position: 'absolute',
      left: space.s2,
      right: space.s2,
      bottom: space.s2,
    },
    wordsWide: {
      left: space.s4,
      right: space.s4,
      bottom: space.s3,
    },
  }),
);
