import { request } from './client';

export type Health = { status: string; version: string | null };

export function health(): Promise<Health> {
  return request<{ status: string; version?: string | null }>('/health', { timeout: 4000 }).then(
    (wire) => ({ status: wire.status, version: wire.version ?? null }),
  );
}
