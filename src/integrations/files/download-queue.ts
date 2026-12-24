export type DownloadLane = 'image' | 'video' | 'other';

/** Чем выше число, тем раньше задача получает слот и тем позже её вытесняют. */
export const DOWNLOAD_PRIORITY = {
  background: 0,
  neighbor: 10,
  focused: 20,
} as const;

/** Загрузку прервали ради более важной; незавершённый файл остаётся для продолжения. */
export class PreemptedError extends Error {
  constructor() {
    super('download was preempted');
    this.name = 'PreemptedError';
  }
}

type Job<T> = {
  key: string;
  lane: DownloadLane;
  priority: number;
  seq: number;
  run: (signal: AbortSignal) => Promise<T>;
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
  controller: AbortController | null;
  running: boolean;
};

/**
 * Очередь скачивания файлов с полосами (сколько задач одного вида идёт сразу),
 * приоритетами и вытеснением: фоновая загрузка уступает место той, которую
 * пользователь ждёт прямо сейчас, и возвращается в очередь после неё.
 */
export function createDownloadQueue(limits: Record<DownloadLane, number>) {
  const active: Record<DownloadLane, number> = { image: 0, video: 0, other: 0 };
  const waiting: Job<unknown>[] = [];
  const jobs = new Map<string, Job<unknown>>();
  let seq = 0;

  function order(): void {
    waiting.sort((left, right) => right.priority - left.priority || left.seq - right.seq);
  }

  function lowestRunning(lane: DownloadLane): Job<unknown> | undefined {
    let lowest: Job<unknown> | undefined;
    for (const job of jobs.values()) {
      if (!job.running || job.lane !== lane) continue;
      if (!lowest || job.priority < lowest.priority) lowest = job;
    }
    return lowest;
  }

  function finish(job: Job<unknown>): void {
    job.running = false;
    job.controller = null;
    active[job.lane] -= 1;
  }

  function start(job: Job<unknown>): void {
    const controller = new AbortController();
    job.controller = controller;
    job.running = true;
    active[job.lane] += 1;
    void job.run(controller.signal).then(
      (value) => {
        finish(job);
        jobs.delete(job.key);
        job.resolve(value);
        pump();
      },
      (error: unknown) => {
        finish(job);
        if (error instanceof PreemptedError) {
          waiting.push(job);
          order();
          pump();
          return;
        }
        jobs.delete(job.key);
        job.reject(error);
        pump();
      },
    );
  }

  function pump(): void {
    order();
    let index = 0;
    while (index < waiting.length) {
      const job = waiting[index];
      if (!job) break;
      if (active[job.lane] < limits[job.lane]) {
        waiting.splice(index, 1);
        start(job);
        continue;
      }
      const victim = lowestRunning(job.lane);
      if (victim && victim.priority < job.priority && !victim.controller?.signal.aborted) {
        victim.controller?.abort();
      }
      index += 1;
    }
  }

  function enqueue<T>(
    key: string,
    lane: DownloadLane,
    priority: number,
    run: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const existing = jobs.get(key);
    if (existing) {
      if (priority > existing.priority) {
        existing.priority = priority;
        order();
        pump();
      }
      return existing.promise as Promise<T>;
    }
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((onDone, onFail) => {
      resolve = onDone;
      reject = onFail;
    });
    const job: Job<T> = {
      key,
      lane,
      priority,
      seq: seq++,
      run,
      promise,
      resolve,
      reject,
      controller: null,
      running: false,
    };
    jobs.set(key, job as Job<unknown>);
    waiting.push(job as Job<unknown>);
    pump();
    return promise;
  }

  return { enqueue };
}
