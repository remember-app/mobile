import assert from 'node:assert/strict';

import { limiter } from '../src/functionality/upload/pool.ts';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// Ранний файл с меньшим приоритетом получает освободившийся слот раньше поздних.
{
  const run = limiter(1);
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const blocker = run(0, async () => {
    events.push('blocker');
    await gate;
    return 'blocker';
  });
  const late = run(2, async () => {
    events.push('late');
    return 'late';
  });
  const middle = run(1, async () => {
    events.push('middle');
    return 'middle';
  });
  const first = run(0, async () => {
    events.push('first');
    return 'first';
  });
  release();
  await Promise.all([blocker, late, middle, first]);
  assert.deepEqual(events, ['blocker', 'first', 'middle', 'late']);
  await tick();
}

// Число задач одного файла не ограничено единицей: один файл занимает все слоты.
{
  const run = limiter(3);
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tasks = [1, 2, 3, 4].map((part) =>
    run(0, async () => {
      events.push(`part${part}`);
      if (part <= 3) await gate;
      return part;
    }),
  );
  await tick();
  assert.deepEqual(events, ['part1', 'part2', 'part3']);
  release();
  await Promise.all(tasks);
  assert.deepEqual(events, ['part1', 'part2', 'part3', 'part4']);
}

console.log('upload limiter check passed');
