import type { ImageSource } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { CircularProgress } from '@/ui/kit/display/circular-progress';
import { Image } from '@/ui/kit/primitives/image';
import { useTheme } from '@/ui/theme';

import { sourceKeyOf } from './tile-metrics';

export const LAYER_FADE = 60;

type Props = {
  preview?: ImageSource | string | null;
  source: ImageSource | string | null;
  hd?: string | null;
  group?: string | null;
  cloud?: boolean;
  fit?: 'contain' | 'cover';
  quality?: boolean;
  instant?: boolean;
  onDimensions?: (width: number, height: number) => void;
};

/**
 * Кадр в несколько слоёв: плиточный превью, затем крупнее и детальный/оригинал.
 * Один и тот же стек рисуют перелёт, страница просмотрщика и возврат на плитку —
 * поэтому качество нигде не может разойтись.
 */
export function PhotoLayers({
  preview,
  source,
  hd,
  group,
  cloud = false,
  fit = 'contain',
  quality = true,
  instant = false,
  onDimensions,
}: Props) {
  const { color } = useTheme();
  const base = preview ?? source;
  const baseKey = sourceKeyOf(base);
  const upgrade = base && source && sourceKeyOf(source) !== baseKey ? source : null;
  const upgradeKey = sourceKeyOf(upgrade);
  const rawHdKey = sourceKeyOf(hd);
  const hdLayer =
    hd && rawHdKey !== '' && rawHdKey !== baseKey && rawHdKey !== upgradeKey ? hd : null;
  const hdKey = sourceKeyOf(hdLayer);
  const [upgradeLoadedKey, setUpgradeLoadedKey] = useState<string | null>(null);
  const [hdLoadedKey, setHdLoadedKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const upgradeFade = useSharedValue(0);
  const hdFade = useSharedValue(0);
  const upgradeReady = upgradeKey !== '' && upgradeLoadedKey === upgradeKey;
  const hdReady = hdKey !== '' && hdLoadedKey === hdKey;
  const upgradeShown = quality && upgradeReady;
  const hdShown = quality && hdReady;

  useEffect(() => {
    setProgress(null);
  }, [baseKey, upgradeKey]);

  useEffect(() => {
    if (instant) return;
    upgradeFade.value = withTiming(upgradeShown ? 1 : 0, { duration: LAYER_FADE });
  }, [instant, upgradeFade, upgradeShown]);

  useEffect(() => {
    if (instant) return;
    hdFade.value = withTiming(hdShown ? 1 : 0, { duration: LAYER_FADE });
  }, [hdFade, hdShown, instant]);

  const onCloudProgress = (event: { progress?: number; loaded: number; total: number }) => {
    // Фототека отдаёт готовый progress 0…1; у сетевых картинок есть байты.
    const share = event.progress;
    if (typeof share === 'number') setProgress(share);
    else if (event.total > 0) setProgress(event.loaded / event.total);
  };
  const upgradeStyle = useAnimatedStyle(() => ({ opacity: instant ? 1 : upgradeFade.value }));
  const hdStyle = useAnimatedStyle(() => ({ opacity: instant ? 1 : hdFade.value }));

  return (
    <View style={StyleSheet.absoluteFill}>
      {base ? (
        <Image
          source={base}
          group={group}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          transition={0}
          cachePolicy="memory-disk"
          onLoad={(event) => {
            const { width, height } = event.source;
            if (width > 0 && height > 0) onDimensions?.(width, height);
            if (cloud && !upgrade) setProgress(null);
          }}
          onProgress={
            cloud && !upgrade
              ? (event) => onCloudProgress(event as typeof event & { progress?: number })
              : undefined
          }
          onError={cloud && !upgrade ? () => setProgress(null) : undefined}
        />
      ) : null}
      {upgrade ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, upgradeStyle]}>
          <Image
            source={upgrade}
            group={group}
            style={StyleSheet.absoluteFill}
            contentFit={fit}
            transition={0}
            cachePolicy="memory-disk"
            onLoad={() => setUpgradeLoadedKey(upgradeKey)}
            onProgress={
              cloud
                ? (event) => onCloudProgress(event as typeof event & { progress?: number })
                : undefined
            }
            onError={cloud ? () => setProgress(null) : undefined}
          />
        </Animated.View>
      ) : null}
      {cloud && progress !== null && progress < 1 && !upgradeReady ? (
        <View pointerEvents="none" style={styles.progress}>
          <CircularProgress
            value={progress}
            size={44}
            stroke={4}
            color={color.paper}
            track="rgba(255,255,255,0.28)"
          />
        </View>
      ) : null}
      {hdLayer ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, hdStyle]}>
          <Image
            source={hdLayer}
            group={group}
            style={StyleSheet.absoluteFill}
            contentFit={fit}
            transition={0}
            cachePolicy="memory-disk"
            onLoad={() => setHdLoadedKey(hdKey)}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  progress: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
