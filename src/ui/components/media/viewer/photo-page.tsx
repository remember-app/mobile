import type { ImageSource } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CircularProgress } from '@/ui/kit/display/circular-progress';
import { Image } from '@/ui/kit/primitives/image';
import { useTheme } from '@/ui/theme';

type Props = {
  source: ImageSource | string | null;
  hd?: string | null;
  group?: string | null;
  cloud?: boolean;
  onDimensions?: (width: number, height: number) => void;
};

export function PhotoPage({ source, hd, group, cloud, onDimensions }: Props) {
  const { color } = useTheme();
  const [hdReady, setHdReady] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => setHdReady(false), [hd]);
  useEffect(() => setProgress(null), [source]);

  return (
    <View style={StyleSheet.absoluteFill}>
      {source ? (
        <>
          <Image
            source={source}
            group={group}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            transition={100}
            cachePolicy="memory-disk"
            onLoad={(event) => {
              const { width, height } = event.source;
              if (width > 0 && height > 0) onDimensions?.(width, height);
            }}
            onProgress={
              cloud
                ? (event) => {
                    // Фототека отдаёт готовый progress 0…1; у сетевых картинок есть байты.
                    const share = (event as typeof event & { progress?: number }).progress;
                    if (typeof share === 'number') setProgress(share);
                    else if (event.total > 0) setProgress(event.loaded / event.total);
                  }
                : undefined
            }
            onError={cloud ? () => setProgress(null) : undefined}
          />
          {cloud && progress !== null && progress < 1 ? (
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
          {hd ? (
            <Image
              source={hd}
              group={group}
              style={[StyleSheet.absoluteFill, hdReady ? null : styles.hidden]}
              contentFit="contain"
              transition={120}
              cachePolicy="memory-disk"
              onLoad={() => setHdReady(true)}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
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
