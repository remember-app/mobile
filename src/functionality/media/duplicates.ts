import { type Item, itemDate } from '@/models';
import type { ProjectItemId } from '@/types/id';

import { groupSimilar } from './similar';

// dHash в 64 бита: до десяти различающихся битов считаем одним ракурсом.
const THRESHOLD = 10;
const HASH = /^[0-9a-f]{16}$/;

type Entry = { id: ProjectItemId; at: number; added: number; first: number; second: number };

const halves = (hash: string): [number, number] => [
  Number.parseInt(hash.slice(0, 8), 16),
  Number.parseInt(hash.slice(8), 16),
];

/**
 * Кадры, которые повторяют более ранний кадр той же сцены.
 * Каждый кадр сравнивается только с первым кадром группы: цепочка похожестей
 * не тянет за собой кадры, которые друг на друга уже не похожи.
 * В каждой группе остаётся самый ранний по съёмке, остальные — лишние.
 */
export function nearDuplicateExtras(
  items: readonly Item[],
  threshold = THRESHOLD,
): Set<ProjectItemId> {
  const entries = items.flatMap((item): Entry[] => {
    const hash = item.media.perceptualHash;
    if (!HASH.test(hash)) return [];
    const [first, second] = halves(hash);
    return [
      {
        id: item.id,
        at: itemDate(item).getTime(),
        added: item.createdAt.getTime(),
        first,
        second,
      },
    ];
  });
  entries.sort((a, b) => a.at - b.at || a.added - b.added || a.id.localeCompare(b.id));
  return groupSimilar(entries, threshold) as Set<ProjectItemId>;
}
