import { config } from '@/config';
import type { ApiErrorCode } from '@/types/api';

import type { ApiErrorWire } from './wire';

export class ApiError extends Error {
  readonly code: ApiErrorCode | null;
  readonly details: Record<string, unknown> | null;

  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const parsed = body as Partial<ApiErrorWire> | null;
    const code = typeof parsed?.error === 'string' ? (parsed.error as ApiErrorCode) : null;
    super(code ?? `request failed with ${status}`);
    this.name = 'ApiError';
    this.code = code;
    this.details = parsed?.details ?? null;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

const SERVER_OVERRIDE = config.api.serverOverride;

function overrideUrl(value: string): string {
  if (!SERVER_OVERRIDE || !value.startsWith('http')) return value;
  try {
    const url = new URL(value);
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return value;
    url.hostname = SERVER_OVERRIDE;
    return url.toString();
  } catch {
    return value;
  }
}

function overrideServer(value: unknown): unknown {
  if (typeof value === 'string') return overrideUrl(value);
  if (Array.isArray(value)) return value.map(overrideServer);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, overrideServer(nested)]),
    );
  }
  return value;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function query(params: Query): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string;
  timeout?: number;
};

const refusals = new Set<(token: string) => void>();

export function onSessionRefused(listener: (token: string) => void): () => void {
  refusals.add(listener);
  return () => {
    refusals.delete(listener);
  };
}

type OutcomeListener = (reachable: boolean, startedAt: number) => void;
const outcomeListeners = new Set<OutcomeListener>();

export function onApiOutcome(listener: OutcomeListener): () => void {
  outcomeListeners.add(listener);
  return () => {
    outcomeListeners.delete(listener);
  };
}

function reportOutcome(reachable: boolean, startedAt: number): void {
  for (const listener of outcomeListeners) listener(reachable, startedAt);
}

export async function request<T>(
  path: string,
  { method = 'GET', body, token, timeout = config.api.timeoutMs }: Options = {},
): Promise<T> {
  const startedAt = Date.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${config.api.baseUrl}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
      });
      text = await response.text();
    } catch (error) {
      reportOutcome(false, startedAt);
      throw error;
    }
    reportOutcome(true, startedAt);
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    if (response.status === 401 && token !== undefined) {
      for (const listener of refusals) listener(token);
    }
    if (!response.ok) throw new ApiError(response.status, parsed);
    return overrideServer(parsed) as T;
  } finally {
    clearTimeout(timer);
  }
}
