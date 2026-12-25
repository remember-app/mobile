import { VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import {
  cachedVariant,
  DOWNLOAD_PRIORITY,
  itemById,
  keepVariant,
  playbackLink,
  variantKey,
} from '@/functionality';
import { useDownloadState } from '@/ui/hooks';
import { Image } from '@/ui/kit/primitives/image';

import { boxFor, mediaSize } from './geometry';
import { useViewerScene } from './scene';
import type { ViewerPhoto } from './types';
import { type ActiveVideo, useSpeedHold, useVideoPlayback, VideoLoading } from './video-controls';

type Props = {
  photo: ViewerPhoto;
  width: number;
  height: number;
  isActive: boolean;
  onSpeedChange: (value: boolean) => void;
  onActiveVideo: (video: ActiveVideo | null) => void;
  onDimensions?: (width: number, height: number) => void;
};

export function VideoPage({
  photo,
  width,
  height,
  isActive,
  onSpeedChange,
  onActiveVideo,
  onDimensions,
}: Props) {
  const scene = useViewerScene();
  const active = isActive && (scene ? scene.videoActive : true);
  const zoomed = scene?.zoomed ?? false;
  const muted = scene?.muted ?? false;
  const speed = scene?.speedMode ? 2 : 1;
  const [uri, setUri] = useState<string | null>(photo.playbackUrl ?? null);
  const retried = useRef(false);
  const poster = photo.preview ?? photo.thumb ?? photo.source;
  const box = boxFor(mediaSize(photo), width, height);
  const speedPress = useSpeedHold({ width, enabled: active && !zoomed, onSpeedChange });
  const item = photo.projectId ? itemById(photo.projectId, photo.id) : undefined;
  const originalState = useDownloadState(item ? variantKey(item, 'original') : null);
  const originalReady = originalState?.phase === 'done';

  useEffect(() => {
    retried.current = false;
    if (!active || !photo.projectId) return;
    const known = photo.playbackUrl;
    // Локальный файл (своя свежая загрузка) не требует ссылки с сервера.
    if (known && !/^https?:\/\//i.test(known)) {
      setUri(known);
      return;
    }
    const current = itemById(photo.projectId, photo.id);
    if (current) {
      const original = cachedVariant(current, 'original');
      if (original) {
        setUri(original);
        return;
      }
      const cached = cachedVariant(current, 'playback');
      if (cached) {
        setUri(cached);
        return;
      }
      void keepVariant(current, 'playback', DOWNLOAD_PRIORITY.focused);
    }
    let live = true;
    void playbackLink(photo.projectId, photo.id).then((fresh) => {
      if (live && fresh) setUri(fresh);
    });
    return () => {
      live = false;
    };
  }, [active, originalReady, photo.id, photo.projectId, photo.playbackUrl]);

  const reload = useCallback(() => {
    if (retried.current || !photo.projectId) return;
    retried.current = true;
    void playbackLink(photo.projectId, photo.id, true).then((fresh) => {
      if (fresh) setUri(fresh);
    });
  }, [photo.id, photo.projectId]);

  return (
    <GestureDetector gesture={speedPress}>
      <View style={[styles.centre, StyleSheet.absoluteFill]}>
        <View style={box}>
          {poster ? (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image
                source={poster}
                group={photo.projectId}
                style={StyleSheet.absoluteFill}
                contentFit="contain"
                cachePolicy="memory-disk"
                onLoad={(event) => {
                  const { width: w, height: h } = event.source;
                  if (w > 0 && h > 0) onDimensions?.(w, h);
                }}
              />
            </View>
          ) : null}
          {active && uri ? (
            <VideoStage
              uri={uri}
              muted={muted}
              speed={speed}
              onFailed={reload}
              onActiveVideo={onActiveVideo}
            />
          ) : null}
        </View>
      </View>
    </GestureDetector>
  );
}

function VideoStage({
  uri,
  muted,
  speed,
  onFailed,
  onActiveVideo,
}: {
  uri: string;
  muted: boolean;
  speed: number;
  onFailed: () => void;
  onActiveVideo: (video: ActiveVideo | null) => void;
}) {
  const { player, playing, loading, toggle } = useVideoPlayback({
    uri,
    muted,
    speed,
    onFailed,
  });

  useEffect(() => {
    onActiveVideo({ player, uri, playing, toggle });
  }, [onActiveVideo, player, playing, toggle, uri]);

  useEffect(() => () => onActiveVideo(null), [onActiveVideo]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
      />
      {loading ? <VideoLoading /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
