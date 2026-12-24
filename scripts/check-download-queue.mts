import assert from 'node:assert/strict';
import {
  createDownloadQueue,
  DOWNLOAD_PRIORITY,
  PreemptedError,
} from '../src/integrations/files/download-queue.ts';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// Важная задача обгоняет фоновую в той же полосе.
{
  const queue = createDownloadQueue({ image: 1, video: 1, other: 1 });
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const blocker = queue.enqueue('block', 'image', DOWNLOAD_PRIORITY.focused, async () => {
    events.push('block');
    await gate;
    return 'block';
  });
  const low = queue.enqueue('low', 'image', DOWNLOAD_PRIORITY.background, async () => {
    events.push('low');
    return 'low';
  });
  const high = queue.enqueue('high', 'image', DOWNLOAD_PRIORITY.focused, async () => {
    events.push('high');
    return 'high';
  });
  release();
  await Promise.all([blocker, low, high]);
  assert.deepEqual(events, ['block', 'high', 'low']);
}

// Повторный запрос того же файла с более высоким приоритетом поднимает задачу и не дублирует её.
{
  const queue = createDownloadQueue({ image: 1, video: 1, other: 1 });
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const blocker = queue.enqueue('block', 'image', DOWNLOAD_PRIORITY.focused, async () => {
    events.push('block');
    await gate;
    return 'block';
  });
  const first = queue.enqueue('a', 'image', DOWNLOAD_PRIORITY.background, async () => {
    events.push('a');
    return 'a';
  });
  const other = queue.enqueue('b', 'image', DOWNLOAD_PRIORITY.background, async () => {
    events.push('b');
    return 'b';
  });
  const promoted = queue.enqueue('a', 'image', DOWNLOAD_PRIORITY.focused, async () => {
    events.push('wrong');
    return 'wrong';
  });
  assert.equal(first, promoted);
  release();
  await Promise.all([blocker, first, other]);
  assert.deepEqual(events, ['block', 'a', 'b']);
}

// Загрузка с сохранением прогресса уступает важной и продолжается после неё.
{
  const queue = createDownloadQueue({ image: 1, video: 1, other: 1 });
  const events: string[] = [];
  let count = 0;
  let started!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const low = queue.enqueue('a', 'video', DOWNLOAD_PRIORITY.background, async (signal) => {
    count += 1;
    events.push(`a${count}-start`);
    if (count === 1) {
      started();
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            events.push('a-abort');
            reject(new PreemptedError());
          },
          { once: true },
        );
      });
    }
    events.push(`a${count}-end`);
    return 'a';
  });
  await firstStarted;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const high = queue.enqueue('b', 'video', DOWNLOAD_PRIORITY.focused, async () => {
    events.push('b-start');
    await gate;
    events.push('b-end');
    return 'b';
  });
  await tick();
  assert.deepEqual(events.slice(0, 3), ['a1-start', 'a-abort', 'b-start']);
  release();
  assert.equal(await high, 'b');
  assert.equal(await low, 'a');
  assert.equal(count, 2);
  assert.deepEqual(events, ['a1-start', 'a-abort', 'b-start', 'b-end', 'a2-start', 'a2-end']);
}

console.log('download queue check passed');
