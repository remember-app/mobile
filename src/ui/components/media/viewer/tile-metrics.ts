import type { ImageSource } from 'expo-image';

export type TileSize = { width: number; height: number };

const MAX_REMEMBERED = 200;
const sizes = new Map<string, TileSize>();

export function sourceKeyOf(source: ImageSource | string | null | undefined): string {
  if (typeof source === 'string') return source;
  if (Array.isArray(source)) return source.map(sourceKeyOf).join('|');
  if (source !== null && source !== undefined && typeof source === 'object' && 'uri' in source) {
    return String(source.uri ?? '');
  }
  return '';
}

/** Натуральный размер плиточного кадра, уже загруженного в сетке. */
export function rememberTileSize(key: string, width: number, height: number): void {
  if (key === '' || width <= 0 || height <= 0) return;
  sizes.delete(key);
  sizes.set(key, { width, height });
  while (sizes.size > MAX_REMEMBERED) {
    const oldest = sizes.keys().next().value;
    if (oldest === undefined) break;
    sizes.delete(oldest);
  }
}

export function tileSizeOf(key: string): TileSize | null {
  return sizes.get(key) ?? null;
}
