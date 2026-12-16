export async function runPool<T>(
  next: () => T | undefined,
  run: (item: T) => Promise<void>,
  size: number,
): Promise<void> {
  const worker = async () => {
    for (;;) {
      const item = next();
      if (item === undefined) return;
      await run(item);
    }
  };
  await Promise.all(Array.from({ length: size }, worker));
}

/** Пропускает не больше `max` задач одновременно, остальные ждут своей очереди. */
export function limiter(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

/**
 * Гоняет части одного файла пулом; первая ошибка останавливает запуск новых частей,
 * уже начатые доигрывают — так что после неудачи каждая часть учтена ровно один раз.
 */
export async function runParts(
  total: number,
  parallel: number,
  run: (number: number) => Promise<void>,
): Promise<unknown | null> {
  let failure: unknown = null;
  let cursor = 1;
  await runPool(
    () => (failure !== null || cursor > total ? undefined : cursor++),
    async (number) => {
      try {
        await run(number);
      } catch (error) {
        failure = failure ?? error;
      }
    },
    parallel,
  );
  return failure;
}
