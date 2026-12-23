import type { ImageSource } from 'expo-image';
import {
  Check,
  CircleX,
  Clock,
  CloudDownload,
  Copy,
  Settings,
  Star,
  Upload,
  X,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { cachedUrl } from '@/integrations/files/media-cache';
import type { DeriveStatus } from '@/models';
import { useUploadStage } from '@/ui/hooks';
import { CircularProgress } from '@/ui/kit/display/circular-progress';
import { Avatar } from '@/ui/kit/primitives/avatar';
import { Image } from '@/ui/kit/primitives/image';
import { Skeleton } from '@/ui/kit/primitives/skeleton';
import { Text } from '@/ui/kit/primitives/text';
import { radius, useTheme } from '@/ui/theme';
import { LabelMark } from '../common/label';

export type TileUpload = {
  localId?: string;
  failed: boolean;
  /** Похоже на уже лежащий кадр: плитка остаётся, но не отправляется. */
  duplicate?: boolean;
  onCancel?: () => void;
};

const CANCEL_REVERT_MS = 4000;

type Stage = { status: string; progress: number; download: number };

function parseStage(stage: string): Stage {
  const [status = '', counts = '0/0', download = '0'] = stage.split(':');
  const [done = '0', total = '0'] = counts.split('/');
  const totalCount = Number(total);
  return {
    status,
    progress: totalCount > 0 ? Number(done) / totalCount : 0,
    download: Number(download) / 100,
  };
}

/** Этап загрузки на плитке: скачивание из облака, очередь, отправка; крестик по нажатию. */
function UploadOverlay({ upload }: { upload: TileUpload }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const stage = useUploadStage(upload.localId);
  const { status, progress, download } = parseStage(stage);
  const failed = upload.failed || status === 'failed';
  const duplicate = upload.duplicate || status === 'suspected';
  const active = !failed && !duplicate;
  const cancellable = active && upload.onCancel !== undefined;
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearArmTimer = () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };
  useEffect(() => () => clearArmTimer(), []);
  useEffect(() => {
    if (!active) {
      clearArmTimer();
      setArmed(false);
    }
  }, [active]);
  const press = () => {
    if (!cancellable) return;
    if (armed) {
      clearArmTimer();
      setArmed(false);
      upload.onCancel?.();
      return;
    }
    setArmed(true);
    clearArmTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      setArmed(false);
    }, CANCEL_REVERT_MS);
  };
  if (failed || duplicate) {
    return (
      <View style={styles.overlay} pointerEvents="none">
        <View style={styles.badge}>
          {duplicate ? (
            <Copy size={22} color={theme.color.onFill} strokeWidth={2} />
          ) : (
            <CircleX size={24} color={theme.color.danger} />
          )}
        </View>
      </View>
    );
  }
  const cloud = status === 'checking';
  const queued = status === 'waiting';
  // Кольцо идёт вперёд без рывков: скачивание из облака занимает первую половину,
  // очередь держит достигнутое, отправка добирает остаток до конца.
  const cloudRef = useRef(false);
  if (cloud && download > 0) cloudRef.current = true;
  const base = cloudRef.current ? 0.5 : 0;
  const value = cloud ? download * 0.5 : queued ? base : base + progress * (1 - base);
  const label = armed
    ? t('action.cancel')
    : cloud
      ? t('upload.downloading')
      : queued
        ? t('upload.queued')
        : t('upload.uploading');
  const icon = armed ? (
    <X size={14} color={theme.color.onFill} strokeWidth={3} />
  ) : cloud ? (
    <CloudDownload size={14} color={theme.color.onFill} strokeWidth={2.4} />
  ) : queued ? (
    <Clock size={14} color={theme.color.onFill} strokeWidth={2.4} />
  ) : (
    <Upload size={14} color={theme.color.onFill} strokeWidth={2.4} />
  );
  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <Pressable
        onPress={press}
        disabled={!cancellable}
        accessibilityRole={cancellable ? 'button' : undefined}
        accessibilityLabel={label}
      >
        <View style={styles.badge}>
          <CircularProgress
            value={value}
            duration={300}
            size={30}
            stroke={3}
            color={theme.color.onFill}
            track="rgba(255,255,255,0.28)"
          />
          <View style={styles.badgeIcon} pointerEvents="none">
            <Animated.View
              key={armed ? 'cancel' : status}
              entering={FadeIn.duration(160)}
              exiting={FadeOut.duration(160)}
            >
              {icon}
            </Animated.View>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

/** Шестерёнка обработки внизу плитки: в очереди стоит, в работе вращается по часовой. */
function DeriveGear({ spinning }: { spinning: boolean }) {
  const { color } = useTheme();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!spinning) {
      cancelAnimation(turn);
      turn.value = 0;
      return;
    }
    turn.value = withRepeat(withTiming(360, { duration: 1400, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(turn);
  }, [spinning, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return (
    <Animated.View style={style}>
      <Settings size={16} color={color.onFill} strokeWidth={2.4} />
    </Animated.View>
  );
}

/** Ключ источника: смена кадра в переиспользованной плитке снова включает заготовку. */
function sourceKeyOf(source: ImageSource | string | null): string {
  if (typeof source === 'string') return source;
  if (Array.isArray(source)) return source.map(sourceKeyOf).join('|');
  if (source !== null && typeof source === 'object' && 'uri' in source) {
    return String(source.uri ?? '');
  }
  return '';
}

type Props = {
  id: string;
  group?: string | null;
  source: ImageSource | string | null;
  upload?: TileUpload;
  selected?: boolean;
  required?: boolean;
  onRequire?: () => void;
  accent?: boolean;
  frameColor?: string;
  note?: string;
  author?: string | null;
  authorAvatarUrl?: string | null;
  labelColors?: string[];
  /** Кадр из фототеки: сетка просит только локальную миниатюру. */
  localOnly?: boolean;
  derive?: DeriveStatus | null;
  onPress: () => void;
  onLongPress?: () => void;
};

export function PhotoTile({
  id,
  group,
  source,
  upload,
  selected,
  required,
  onRequire,
  accent,
  frameColor,
  note,
  author,
  authorAvatarUrl,
  labelColors,
  localOnly,
  derive,
  onPress,
  onLongPress,
}: Props) {
  const theme = useTheme();
  const chosen = selected === true;
  const sourceKey = sourceKeyOf(source);
  const processing = derive === 'queued' || derive === 'running';
  // Быстрый предпросмотр фототеки приходит неготовым: в память его можно, на диск — нет,
  // иначе недогруженный кадр переживёт перезапуск и останется мыльным.
  const cachePolicy = sourceKey.startsWith('ph://') ? 'memory' : 'memory-disk';
  // Кадр из локального кэша показываем сразу: заготовка нужна только пока картинки нет.
  // Помним, какой именно источник уже показан: смена группы (например, когда загрузка
  // становится кадром воспоминания) не должна снова накрывать загруженную картинку.
  const [loadedKey, setLoadedKey] = useState<string | null>(() =>
    sourceKey !== '' && cachedUrl(sourceKey, group ?? null) !== null ? sourceKey : null,
  );
  const [failedKey, setFailedKey] = useState<string | null>(null);
  useEffect(() => {
    if (sourceKey !== '' && cachedUrl(sourceKey, group ?? null) !== null) setLoadedKey(sourceKey);
  }, [group, sourceKey]);
  const loaded = sourceKey !== '' && loadedKey === sourceKey;
  const noPreview = localOnly === true && sourceKey !== '' && failedKey === sourceKey;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={selected === undefined ? undefined : 'checkbox'}
      accessibilityState={selected === undefined ? undefined : { checked: chosen }}
      style={styles.tile}
    >
      {source && !noPreview ? (
        <Image
          source={source}
          group={group}
          style={styles.fill}
          contentFit="cover"
          transition={120}
          cachePolicy={cachePolicy}
          recyclingKey={id}
          onLoad={() => setLoadedKey(sourceKey)}
          onError={() => setFailedKey(sourceKey)}
        />
      ) : null}
      {noPreview ? (
        <View style={[styles.fill, styles.cloudPlaceholder]} pointerEvents="none">
          <CloudDownload size={28} color={theme.color.muted} />
        </View>
      ) : null}
      {loaded || noPreview ? null : (
        <Skeleton style={StyleSheet.absoluteFill} width="100%" height="100%" round={radius.tile} />
      )}
      {upload?.failed || (loaded && chosen) ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade]} />
      ) : null}
      {loaded && note ? (
        <View style={styles.note} pointerEvents="none">
          <Text role="metaSm" tone="onFill">
            {note}
          </Text>
        </View>
      ) : null}
      {loaded && chosen ? (
        <View
          pointerEvents="none"
          style={[
            styles.check,
            { backgroundColor: theme.color.accent, borderColor: theme.color.accent },
          ]}
        >
          <Check size={14} color={theme.color.onFill} strokeWidth={3} />
        </View>
      ) : null}
      {loaded && chosen && onRequire ? (
        <Pressable
          onPress={onRequire}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityState={{ selected: !!required }}
          style={styles.star}
        >
          <Star
            size={17}
            color={required ? theme.color.accent : theme.color.onFill}
            fill={required ? theme.color.accent : 'transparent'}
            strokeWidth={2.4}
          />
        </Pressable>
      ) : null}
      {upload ? <UploadOverlay upload={upload} /> : null}
      {!upload && processing ? (
        <View style={styles.derive} pointerEvents="none">
          <DeriveGear spinning={derive === 'running'} />
        </View>
      ) : null}
      {loaded && labelColors && labelColors.length > 0 ? (
        <View style={styles.labels} pointerEvents="none">
          {labelColors.slice(0, 4).map((tint, at) => (
            <LabelMark key={at} tint={tint} size={18} />
          ))}
        </View>
      ) : null}
      {loaded && author ? (
        <View style={styles.author} pointerEvents="none">
          <Avatar name={author} size={24} uri={authorAvatarUrl} />
        </View>
      ) : null}
      {loaded && (accent || frameColor) ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.frame,
            { borderColor: frameColor ?? theme.color.accent },
          ]}
        />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    borderRadius: radius.tile,
    overflow: 'hidden',
  },
  frame: {
    borderWidth: 2,
    borderRadius: radius.tile,
  },
  fill: {
    flex: 1,
  },
  cloudPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(128,128,128,0.18)',
  },
  shade: {
    backgroundColor: 'rgba(0,0,0,0.26)',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  badgeIcon: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  derive: {
    position: 'absolute',
    left: 4,
    bottom: 4,
  },
  check: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  star: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 27,
    height: 27,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  note: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    alignItems: 'center',
  },
  labels: {
    position: 'absolute',
    top: 4,
    left: 4,
    flexDirection: 'row',
    gap: 4,
  },
  author: {
    position: 'absolute',
    left: 4,
    bottom: 4,
  },
});
