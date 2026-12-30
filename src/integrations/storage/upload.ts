export class StorageError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

/** Столько часть может не отдавать прогресс, прежде чем считаться зависшей. */
const STALL_MS = 60_000;
/** Запасной предел на всю часть: медленная, но идущая загрузка живёт сколько нужно. */
const REQUEST_TIMEOUT_MS = 30 * 60_000;

export function putPart(url: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let stall: ReturnType<typeof setTimeout> | null = null;

    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      if (stall !== null) clearTimeout(stall);
      run();
    };

    // Таймаут — по отсутствию прогресса, а не по общему времени: на медленной сети
    // часть может идти минутами, и обрывать её нельзя.
    const resetStall = () => {
      if (stall !== null) clearTimeout(stall);
      stall = setTimeout(() => {
        finish(() => {
          xhr.abort();
          reject(new StorageError(null, 'storage upload stalled'));
        });
      }, STALL_MS);
    };

    xhr.open('PUT', url);
    xhr.timeout = REQUEST_TIMEOUT_MS;
    xhr.upload.onprogress = resetStall;
    xhr.onload = () =>
      finish(() => {
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new StorageError(xhr.status, `storage answered ${xhr.status}`));
          return;
        }
        const etag = xhr.getResponseHeader('etag');
        if (!etag) {
          reject(new StorageError(xhr.status, 'storage sent no etag'));
          return;
        }
        resolve(etag);
      });
    xhr.onerror = () => finish(() => reject(new StorageError(null, 'storage request failed')));
    xhr.ontimeout = () => finish(() => reject(new StorageError(null, 'storage request timed out')));
    xhr.onabort = () => finish(() => reject(new StorageError(null, 'storage request aborted')));

    resetStall();
    try {
      xhr.send(bytes);
    } catch (error) {
      finish(() =>
        reject(
          new StorageError(null, error instanceof Error ? error.message : 'storage request failed'),
        ),
      );
    }
  });
}
