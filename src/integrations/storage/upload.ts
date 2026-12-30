export class StorageError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

export async function putPart(url: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 60_000);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        body: bytes,
        signal: abort.signal,
      });
    } catch (error) {
      throw new StorageError(
        null,
        error instanceof Error ? error.message : 'storage request failed',
      );
    }
    if (!response.ok)
      throw new StorageError(response.status, `storage answered ${response.status}`);
    const etag = response.headers.get('etag');
    if (!etag) throw new StorageError(response.status, 'storage sent no etag');
    return etag;
  } finally {
    clearTimeout(timer);
  }
}
