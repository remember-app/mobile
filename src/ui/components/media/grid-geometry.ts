export type GridMetrics = {
  width: number;
  height: number;
  columns: number;
  pitch: number;
  /** Нижний отступ в координатах содержимого — с него начинается перевёрнутый список. */
  start: number;
  scroll: number;
  count: number;
  /** Пустых клеток в начале первого ряда: сдвиг держит конец списка справа внизу. */
  lead: number;
};

export type CellPoint = { col: number; row: number };

function validMetrics(m: GridMetrics): boolean {
  return m.width > 0 && m.height > 0 && m.pitch > 0 && m.columns > 0 && m.count > 0;
}

function rowsOf(m: GridMetrics): number {
  return Math.ceil((m.count + m.lead) / m.columns);
}

/** Непрерывные координаты плитки под точкой касания; null — точка вне сетки. */
export function cellPoint(x: number, y: number, m: GridMetrics): CellPoint | null {
  if (!validMetrics(m)) return null;
  const rows = rowsOf(m);
  // Список перевёрнут: визуальный верх соответствует большему значению содержимого.
  const contentY = m.height + m.scroll - y;
  const col = x / m.pitch;
  const fromBottom = (contentY - m.start) / m.pitch;
  if (col < 0 || col >= m.columns || fromBottom < 0 || fromBottom >= rows) return null;
  return { col, row: rows - fromBottom };
}

/** Координаты ближайшей плитки, если палец ушёл в отступ или за границу сетки. */
export function clampedCellPoint(x: number, y: number, m: GridMetrics): CellPoint | null {
  if (!validMetrics(m)) return null;
  const rows = rowsOf(m);
  const contentY = m.height + m.scroll - y;
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max - 0.001);
  return {
    col: clamp(x / m.pitch, m.columns),
    row: clamp(rows - (contentY - m.start) / m.pitch, rows),
  };
}

export function cellPosition(point: CellPoint, m: GridMetrics): number | null {
  const col = Math.floor(point.col);
  const row = Math.floor(point.row);
  if (col < 0 || col >= m.columns || row < 0) return null;
  const index = row * m.columns + col - m.lead;
  return index >= 0 && index < m.count ? index : null;
}

/** Непрерывный диапазон плиток между стартовой и конечной в порядке сетки. */
export function rangeBounds(
  from: number,
  to: number,
  count: number,
): { lo: number; hi: number } | null {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  if (hi < 0 || lo >= count) return null;
  return { lo: Math.max(0, lo), hi: Math.min(count - 1, hi) };
}
