import type { ImageSource } from 'expo-image';
import { Check, CircleX, Copy, Star, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { progressOf } from '@/functionality';
import { cachedUrl } from '@/integrations/files/media-cache';
import { useUploads } from '@/ui/hooks';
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

/** Свой прогресс на плитку: отправка обновляет только кольцо, а не весь список кадров. */
function UploadRing({ localId, color }: { localId?: string; color: string }) {
  const uploads = useUploads();
  const upload = localId ? uploads.items.find((item) => item.localId === localId) : undefined;
  const progress = upload ? progressOf(upload) : null;
  const value = progress && progress.total > 0 ? progress.done / progress.total : 0;
  return (
    <CircularProgress
      value={value}
      size={30}
      stroke={3}
      color={color}
      track="rgba(255,255,255,0.28)"
    />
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
  emptyMark?: boolean;
  accent?: boolean;
  frameColor?: string;
  note?: string;
  author?: string | null;
  authorAvatarUrl?: string | null;
  labelColors?: string[];
  onPress: () => void;
  onSelect?: () => void;
};

export function PhotoTile({
  id,
  group,
  source,
  upload,
  selected,
  required,
  onRequire,
  emptyMark = true,
  accent,
  frameColor,
  note,
  author,
  authorAvatarUrl,
  labelColors,
  onPress,
  onSelect,
}: Props) {
  const theme = useTheme();
  const { t } = useTranslation();
  const chosen = selected === true;
  const cancellable = upload !== undefined && upload.onCancel !== undefined;
  const sourceKey = sourceKeyOf(source);
  // Быстрый предпросмотр фототеки приходит неготовым: в память его можно, на диск — нет,
  // иначе недогруженный кадр переживёт перезапуск и останется мыльным.
  const cachePolicy = sourceKey.startsWith('ph://') ? 'memory' : 'memory-disk';
  // Кадр из локального кэша показываем сразу: заготовка нужна только пока картинки нет.
  // Помним, какой именно источник уже показан: смена группы (например, когда загрузка
  // становится кадром воспоминания) не должна снова накрывать загруженную картинку.
  const [loadedKey, setLoadedKey] = useState<string | null>(() =>
    sourceKey !== '' && cachedUrl(sourceKey, group ?? null) !== null ? sourceKey : null,
  );
  useEffect(() => {
    if (sourceKey !== '' && cachedUrl(sourceKey, group ?? null) !== null) setLoadedKey(sourceKey);
  }, [group, sourceKey]);
  const loaded = sourceKey !== '' && loadedKey === sourceKey;
  return (
    <Pressable onPress={onPress} style={styles.tile}>
      {source ? (
        <Image
          source={source}
          group={group}
          style={styles.fill}
          contentFit="cover"
          transition={120}
          cachePolicy={cachePolicy}
          recyclingKey={id}
          onLoad={() => setLoadedKey(sourceKey)}
        />
      ) : null}
      {loaded ? null : (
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
      {loaded && selected !== undefined && (chosen || emptyMark) ? (
        <Pressable
          onPress={onSelect}
          hitSlop={10}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: chosen }}
          style={[
            styles.check,
            chosen
              ? { backgroundColor: theme.color.accent, borderColor: theme.color.accent }
              : styles.checkOff,
          ]}
        >
          {chosen ? <Check size={14} color={theme.color.onFill} strokeWidth={3} /> : null}
        </Pressable>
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
      {upload ? (
        <View style={styles.overlay} pointerEvents="none">
          <View style={styles.badge}>
            {upload.duplicate ? (
              <Copy size={22} color={theme.color.onFill} strokeWidth={2} />
            ) : upload.failed ? (
              <CircleX size={24} color={theme.color.danger} />
            ) : (
              <UploadRing localId={upload.localId} color={theme.color.onFill} />
            )}
          </View>
        </View>
      ) : null}
      {cancellable ? (
        <Pressable
          onPress={upload?.onCancel}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('action.cancel')}
          style={styles.cancel}
        >
          {upload?.failed ? null : <X size={13} color={theme.color.onFill} strokeWidth={2.8} />}
        </Pressable>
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
  shade: {
    backgroundColor: 'rgba(0,0,0,0.38)',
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
  cancel: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 44,
    height: 44,
    marginTop: -22,
    marginLeft: -22,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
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
  checkOff: {
    borderColor: 'rgba(255,255,255,0.8)',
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
