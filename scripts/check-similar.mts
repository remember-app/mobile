import assert from 'node:assert/strict';
import { groupSimilar } from '../src/functionality/media/similar.ts';

const zero = { first: 0, second: 0 };
const close = { first: (1 << 10) - 1, second: 0 };
const far = { first: (1 << 20) - 1, second: 0 };

// a и b похожи, b и c тоже, но a и c — уже нет: b один остаётся лишним.
const chain = groupSimilar(
  [
    { id: 'a', ...zero },
    { id: 'b', ...close },
    { id: 'c', ...far },
  ],
  10,
);
assert.deepEqual([...chain], ['b']);

// Точные повторы: лишним становится второй, первый остаётся.
const pair = groupSimilar(
  [
    { id: 'x', ...zero },
    { id: 'y', ...zero },
  ],
  0,
);
assert.deepEqual([...pair], ['y']);

// Далеко стоящие кадры не склеиваются даже большим порогом.
const apart = groupSimilar(
  [
    { id: 'a', ...zero },
    { id: 'b', ...far },
  ],
  10,
);
assert.equal(apart.size, 0);

console.log('similar frames check passed');
