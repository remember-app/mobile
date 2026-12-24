import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Check, Music, Sparkles } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { songUrl } from '@/functionality';
import { cachedUrl, DOWNLOAD_PRIORITY, keepUrl } from '@/integrations/files/media-cache';
import type { Song } from '@/models';
import type { SongId } from '@/types/id';
import { Button } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Divider } from '@/ui/kit/primitives/bits';
import { Card } from '@/ui/kit/primitives/card';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, themed, useTheme } from '@/ui/theme';

import { OrderPage } from './wizard';

const WAVE = [0.45, 0.75, 1, 0.7, 0.55];
const ON_PHOTO = '#ffffff';

export function MusicPage({
  songs,
  musicIds,
  onSelect,
  onGenerate,
  onRefresh,
  generating,
  price,
  generationError,
  active,
  width,
  height,
  top,
  bottom,
}: {
  songs: readonly Song[];
  musicIds: readonly string[];
  onSelect: (mediaId: string) => void;
  onGenerate: () => void;
  onRefresh: () => void;
  generating: boolean;
  price?: string;
  generationError: string | null;
  active: boolean;
  width: number;
  height: number;
  top: number;
  bottom: number;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [playingId, setPlayingId] = useState<SongId | null>(null);
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);

  const togglePlay = async (song: Song) => {
    if (playingId === song.id) {
      player.pause();
      setPlayingId(null);
      return;
    }
    try {
      const url = await songUrl(song.id);
      const local = cachedUrl(url, null, 'music');
      player.replace(local ?? url);
      player.play();
      setPlayingId(song.id);
      if (!local) void keepUrl(url, null, 'music', DOWNLOAD_PRIORITY.focused);
    } catch {
      setPlayingId(null);
    }
  };

  useEffect(() => {
    if (!active && playingId) {
      player.pause();
      setPlayingId(null);
    }
  }, [active, player, playingId]);

  useEffect(() => {
    if (playingId && status.didJustFinish) setPlayingId(null);
  }, [playingId, status.didJustFinish]);

  useEffect(() => {
    if (!active) return;
    if (!songs.some((song) => song.status === 'generating')) return;
    const timer = setInterval(onRefresh, 5000);
    return () => clearInterval(timer);
  }, [active, onRefresh, songs]);

  return (
    <OrderPage width={width} height={height}>
      <Card clip style={[styles.card, { marginTop: top + space.s2, marginBottom: bottom }]}>
        {songs.length === 0 ? (
          <View style={styles.empty}>
            <Text role="meta" tone="muted">
              {t('montage.order.noMusicChoice')}
            </Text>
          </View>
        ) : (
          <FlatList
            inverted
            data={songs}
            style={styles.list}
            keyExtractor={(song) => song.originalId}
            showsVerticalScrollIndicator={false}
            renderItem={({ item, index }) => (
              <View>
                {index === 0 ? null : <Divider hairline />}
                <TrackRow
                  song={item}
                  on={musicIds.includes(item.originalId)}
                  playing={playingId === item.id}
                  onPlay={() => void togglePlay(item)}
                  onSelect={() => onSelect(item.originalId)}
                />
              </View>
            )}
          />
        )}
        <View>
          <Divider hairline />
          <View style={styles.generateBody}>
            <Button
              label={
                generating ? t('montage.order.generatingMusic') : t('montage.order.generateMusic')
              }
              icon={Sparkles}
              variant="primary"
              disabled={generating}
              price={price}
              onPress={onGenerate}
            />
            {generationError ? (
              <Text role="meta" tone="danger">
                {generationError}
              </Text>
            ) : null}
          </View>
        </View>
      </Card>
    </OrderPage>
  );
}

function TrackRow({
  song,
  on,
  playing,
  onPlay,
  onSelect,
}: {
  song: Song;
  on: boolean;
  playing: boolean;
  onPlay: () => void;
  onSelect: () => void;
}) {
  const { color } = useTheme();
  const styles = useStyles();
  const playable = song.status === 'ready';
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={song.name}
        accessibilityState={{ disabled: !playable }}
        disabled={!playable}
        onPress={onPlay}
        style={styles.trackMain}
      >
        <View style={styles.art}>
          {song.status === 'generating' ? (
            <CircularSpinner size={18} />
          ) : song.coverUrl ? (
            <Image
              source={song.coverUrl}
              scope="music"
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <Music size={18} color={color.muted} />
          )}
          {playing ? (
            <>
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.artShade]} />
              <Waveform />
            </>
          ) : null}
        </View>
        <View style={styles.trackWords}>
          <Text role="row" numberOfLines={1} style={playing ? { color: color.accentText } : null}>
            {song.name}
          </Text>
          {song.author ? (
            <View style={styles.author}>
              {song.generated ? <Sparkles size={12} color={color.accent} /> : null}
              <Text role="meta" tone="muted" numberOfLines={1} style={styles.authorName}>
                {song.author}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={song.name}
        hitSlop={20}
        onPress={onSelect}
        style={styles.checkHit}
      >
        <CheckMark on={on} />
      </Pressable>
    </View>
  );
}

function Waveform() {
  const { color } = useTheme();
  const styles = useStyles();
  return (
    <View pointerEvents="none" style={styles.wave}>
      {WAVE.map((height, index) => (
        <Bar
          key={index}
          height={height}
          tint={index === 2 ? color.accent : ON_PHOTO}
          delay={index * 90}
        />
      ))}
    </View>
  );
}

function Bar({ height, tint, delay }: { height: number; tint: string; delay: number }) {
  const styles = useStyles();
  const value = useSharedValue(0);
  useEffect(() => {
    value.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 420, easing: Easing.inOut(Easing.ease) }), -1, true),
    );
  }, [delay, value]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: 0.35 + value.value * 0.65 }],
  }));
  return (
    <Animated.View style={[styles.bar, { height: 24 * height, backgroundColor: tint }, style]} />
  );
}

function CheckMark({ on }: { on: boolean }) {
  const { color } = useTheme();
  const styles = useStyles();
  return (
    <View
      style={[
        styles.check,
        {
          borderColor: on ? color.accent : color.line,
          backgroundColor: on ? color.accent : 'transparent',
        },
      ]}
    >
      {on ? <Check size={16} color={color.onFill} /> : null}
    </View>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    card: {
      flex: 1,
      marginHorizontal: space.s5,
    },
    list: {
      flex: 1,
    },
    empty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: space.s4,
    },
    check: {
      width: 26,
      height: 26,
      borderRadius: radius.pill,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.s3,
      minHeight: 60,
      paddingVertical: space.s2,
      paddingHorizontal: space.s4,
    },
    trackMain: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s2,
    },
    art: {
      width: 48,
      height: 48,
      borderRadius: radius.tile,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(128,128,128,0.25)',
    },
    artShade: {
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    wave: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    bar: {
      width: 4,
      borderRadius: 2,
    },
    trackWords: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    author: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    authorName: {
      flexShrink: 1,
    },
    generateBody: {
      padding: space.s3,
      gap: space.s2,
    },
    checkHit: {
      padding: space.s1,
    },
  }),
);
