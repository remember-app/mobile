import assert from 'node:assert/strict';
import { limiter, runParts } from '../src/functionality/upload/pool.ts';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// limiter пропускает не больше max задач и выполняет все.
let active = 0;
let peak = 0;
let ran = 0;
const gate = limiter(3);
await Promise.all(
  Array.from({ length: 12 }, (_, at) =>
    gate(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await sleep((at % 4) + 1);
      ran += 1;
      active -= 1;
    }),
  ),
);
assert.equal(ran, 12);
assert.equal(peak, 3);

// runParts запускает каждую часть ровно один раз.
const all: number[] = [];
const none = await runParts(9, 3, async (number) => {
  all.push(number);
  await sleep(1);
});
assert.equal(none, null);
assert.equal(new Set(all).size, 9);

// Первая ошибка останавливает новые части, начатые доигрывают.
const started: number[] = [];
let live = 0;
let most = 0;
const failure = await runParts(9, 3, async (number) => {
  started.push(number);
  live += 1;
  most = Math.max(most, live);
  try {
    await sleep(2);
    if (number === 4) throw new Error('part 4 broke');
  } finally {
    live -= 1;
  }
});
assert.ok(failure instanceof Error && failure.message === 'part 4 broke');
assert.ok(most <= 3);
assert.equal(new Set(started).size, started.length);
assert.ok(started.every((number) => number <= 4 + 3));

console.log('upload pool check passed');
