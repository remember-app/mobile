import { Image as ExpoImage, type ImageProps } from 'expo-image';
import { useEffect, useState } from 'react';

import {
  cachedUrl,
  DOWNLOAD_PRIORITY,
  keepFile,
  type MediaScope,
  onCacheCleared,
  urlKey,
} from '@/integrations/files/media-cache';

type Props = ImageProps & {
  group?: string | null;
  scope?: MediaScope;
  downloadPriority?: number;
};

export function Image({
  source,
  group,
  scope,
  downloadPriority = DOWNLOAD_PRIORITY.focused,
  onLoad,
  ...rest
}: Props) {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => onCacheCleared(() => setEpoch((value) => value + 1)), []);

  const uri = uriOf(source);
  const key = uri ? urlKey(uri) : null;
  const cacheId = key?.id ?? null;
  const cacheExt = key?.ext ?? null;
  const [local, setLocal] = useState<string | null>(() =>
    uri ? cachedUrl(uri, group ?? null, scope) : null,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!uri || !cacheId || !cacheExt) {
      setLocal(null);
      return;
    }
    const known = cachedUrl(uri, group ?? null, scope);
    if (known) {
      setLocal(known);
      return;
    }
    setLocal(null);
    let live = true;
    void keepFile(
      {
        id: cacheId,
        ext: cacheExt,
        group: group ?? null,
        scope,
        priority: downloadPriority,
      },
      () => Promise.resolve(uri),
    ).then((path) => {
      if (!live) return;
      if (path) setLocal(path);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [cacheExt, cacheId, downloadPriority, epoch, group, scope, uri]);

  // Сетевая картинка показывается только после скачивания в общий кеш: так все
  // файлы идут через одну очередь с приоритетами, а не мимо неё.
  const waiting = Boolean(uri && cacheId && !local && !failed);

  return (
    <ExpoImage
      {...rest}
      source={local ? { uri: local } : waiting ? undefined : source}
      onLoad={onLoad}
    />
  );
}

function uriOf(source: ImageProps['source']): string | null {
  if (!source) return null;
  if (typeof source === 'string') return source;
  if (typeof source === 'number') return null;
  if (Array.isArray(source)) {
    const first = source[0];
    if (first === undefined) return null;
    if (typeof first === 'string') return first;
    return uriOf(first);
  }
  if ('uri' in source) return source.uri ?? null;
  return null;
}
