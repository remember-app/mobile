import { onApiOutcome } from '@/integrations/api/client';
import { health } from '@/integrations/api/health';
import { isAppActive, watchAppActive } from '@/integrations/app-state';
import { type Connection, networkStatus, watchNetwork } from '@/integrations/network';

export type DeviceStatus = 'unknown' | 'online' | 'offline';
export type ServerStatus = 'unknown' | 'reachable' | 'unreachable';

export type NetworkState = {
  status: DeviceStatus;
  type: string | null;
  server: ServerStatus;
  checking: boolean;
};

/** Как часто приложение само проверяет сервер, пока всё в порядке. */
const HEARTBEAT_MS = 30000;
const RETRY_DELAYS = [100, 200, 500, 1000, 2000, 4000, 8000, 16000];
const RETRY_PLATEAU_MS = 20000;

let device: { status: DeviceStatus; type: string | null } = { status: 'unknown', type: null };
let server: ServerStatus = 'unknown';
let checking = false;
let override: boolean | null = null;

let probing = false;
let pendingProbe = false;
let attempt = 0;
/** Запросы, начатые до смены сети, ничего не говорят о новой — их исход отбрасываем. */
let barrier = 0;
let lastReachableAt = 0;
let appActive = isAppActive();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;

const stateListeners = new Set<() => void>();
const connectionListeners = new Set<() => void>();

function build(): NetworkState {
  return {
    status: override === null ? device.status : override ? 'online' : 'offline',
    type: override === null ? device.type : 'test',
    server,
    checking,
  };
}

let snapshot: NetworkState = build();

export const networkState = (): NetworkState => snapshot;

function emit(): void {
  snapshot = build();
  for (const listener of stateListeners) listener();
}

function notifyConnection(): void {
  for (const listener of connectionListeners) listener();
}

export const subscribeNetwork = (listener: () => void): (() => void) => {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
};

export const subscribeConnection = (listener: () => void): (() => void) => {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
};

export const isOnline = (): boolean => (override === null ? device.status === 'online' : override);

export function setNetworkOverride(online: boolean | null): void {
  override = online;
  markStale();
  cancelRetry();
  cancelHeartbeat();
  attempt = 0;
  emit();
  notifyConnection();
  if (online === null) {
    void refreshNetwork().then(() => {
      if (isOnline() && !probing) void probe();
    });
    return;
  }
  if (online) void probe();
}

function markStale(): void {
  barrier = Date.now();
  if (server === 'reachable') server = 'unknown';
}

function cancelRetry(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function cancelHeartbeat(): void {
  if (heartbeatTimer) {
    clearTimeout(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function setChecking(next: boolean): void {
  if (checking === next) return;
  checking = next;
  emit();
}

function setServer(next: ServerStatus): void {
  if (server === next) return;
  server = next;
  if (server === 'reachable') attempt = 0;
  emit();
  reschedule();
}

function reschedule(): void {
  if (probing) return;
  if (!appActive || !isOnline()) {
    cancelRetry();
    cancelHeartbeat();
    return;
  }
  if (server === 'unreachable') {
    cancelHeartbeat();
    scheduleRetry();
    return;
  }
  cancelRetry();
  if (server === 'reachable') startHeartbeat();
  else cancelHeartbeat();
}

function scheduleRetry(): void {
  if (retryTimer) return;
  const delay = attempt < RETRY_DELAYS.length ? RETRY_DELAYS[attempt] : RETRY_PLATEAU_MS;
  attempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!appActive || !isOnline() || server !== 'unreachable') return;
    void probe();
  }, delay);
}

function startHeartbeat(): void {
  if (heartbeatTimer) return;
  heartbeatTimer = setTimeout(() => {
    heartbeatTimer = null;
    if (!appActive || !isOnline() || server !== 'reachable' || probing) return;
    void probe();
  }, HEARTBEAT_MS);
}

async function probe(): Promise<void> {
  if (!appActive || !isOnline()) return;
  if (probing) {
    pendingProbe = true;
    return;
  }
  probing = true;
  pendingProbe = false;
  cancelRetry();
  cancelHeartbeat();
  setChecking(true);
  try {
    await health();
  } catch {
    // исход запроса уже передан через onApiOutcome
  }
  probing = false;
  if (pendingProbe && appActive && isOnline()) {
    pendingProbe = false;
    void probe();
    return;
  }
  pendingProbe = false;
  setChecking(false);
  reschedule();
}

onApiOutcome((reachable, startedAt) => {
  if (startedAt < barrier) return;
  if (reachable) {
    lastReachableAt = Date.now();
    setServer('reachable');
    return;
  }
  if (startedAt < lastReachableAt) return;
  setServer('unreachable');
});

let networkEpoch = 0;

function apply(connection: Connection): void {
  networkEpoch += 1;
  const next = {
    status: connection.online ? ('online' as const) : ('offline' as const),
    type: connection.type,
  };
  if (device.status === next.status && device.type === next.type) return;
  device = next;
  markStale();
  cancelRetry();
  cancelHeartbeat();
  attempt = 0;
  emit();
  notifyConnection();
  if (isOnline()) void probe();
}

export async function refreshNetwork(): Promise<void> {
  const epoch = networkEpoch;
  const connection = await networkStatus().catch(() => null);
  if (!connection || networkEpoch !== epoch) return;
  apply(connection);
}

watchAppActive((active) => {
  appActive = active;
  if (active) {
    attempt = 0;
    void refreshNetwork().then(() => {
      if (appActive && isOnline() && !probing) void probe();
    });
    return;
  }
  cancelRetry();
  cancelHeartbeat();
});

// Первичный опрос сети не должен затирать более свежее событие от системы.
let heardDevice = false;
watchNetwork((connection) => {
  heardDevice = true;
  apply(connection);
});
void networkStatus().then(
  (connection) => {
    if (!heardDevice) apply(connection);
  },
  () => undefined,
);
