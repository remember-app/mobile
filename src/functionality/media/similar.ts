export type SimilarEntry = {
  id: string;
  first: number;
  second: number;
};

function bitCount(value: number): number {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

const distance = (left: SimilarEntry, right: SimilarEntry): number =>
  bitCount(left.first ^ right.first) + bitCount(left.second ^ right.second);

/**
 * Группирует похожие кадры по первому в группе, а не по цепочке: кадр, похожий
 * на соседа, но не на первый в группе, остаётся отдельным. Порядок входа — по
 * времени съёмки; из каждой группы остаётся первый, остальные — лишние.
 */
export function groupSimilar(entries: readonly SimilarEntry[], threshold: number): Set<string> {
  const groups: SimilarEntry[][] = [];
  for (const entry of entries) {
    const group = groups.find(
      (candidate) => candidate[0] !== undefined && distance(candidate[0], entry) <= threshold,
    );
    if (group) group.push(entry);
    else groups.push([entry]);
  }
  const extras = new Set<string>();
  for (const group of groups) {
    for (const entry of group.slice(1)) extras.add(entry.id);
  }
  return extras;
}
