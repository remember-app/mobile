import { useEffect, useRef, useState } from 'react';

import { resolveLinks } from '@/functionality';
import type { Item } from '@/models';

export type GalleryMedia = {
  large: Record<string, string>;
};

export function useGalleryMedia(items: readonly Item[]): GalleryMedia {
  const [large, setLarge] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());

  useEffect(() => {
    let live = true;
    // Просим снова, когда у кадра появляется крупная версия: до неё ссылки просто нет.
    const fresh = items.filter((item) => {
      const variant = item.kind === 'photo' ? item.variants.previews.large : undefined;
      return variant !== undefined && !requested.current.has(`${item.id}:${variant}`);
    });
    if (fresh.length === 0) return;
    for (const item of fresh) requested.current.add(`${item.id}:${item.variants.previews.large}`);
    void resolveLinks(fresh, 'large').then((found) => {
      if (!live || Object.keys(found).length === 0) return;
      setLarge((was) => ({ ...was, ...found }));
    });
    return () => {
      live = false;
    };
  }, [items]);

  return { large };
}
