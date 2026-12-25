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

/** Пропускает не больше `max` задач одновременно; ждущие идут по приоритету, меньшее число — раньше. */
export function limiter(max: number): <T>(priority: number, task: () => Promise<T>) => Promise<T> {
  let active = 0;
  let seq = 0;
  const waiting: { priority: number; seq: number; resolve: () => void }[] = [];
  const nextWaiter = () => {
    if (waiting.length === 0) return undefined;
    waiting.sort((left, right) => left.priority - right.priority || left.seq - right.seq);
    return waiting.shift();
  };
  return async (priority, task) => {
    if (active < max) active += 1;
    else {
      await new Promise<void>((resolve) => {
        waiting.push({ priority, seq: seq++, resolve });
      });
    }
    try {
      return await task();
    } finally {
      active -= 1;
      const next = nextWaiter();
      if (next) {
        active += 1;
        next.resolve();
      }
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
