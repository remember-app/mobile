import * as Network from 'expo-network';

export type Connection = {
  online: boolean;
  type: string | null;
};

// isInternetReachable врёт при рабочем API (например, в локальной сети без выхода в интернет),
// поэтому о сети судим по подключению к интерфейсу, а доступность сервера проверяет health.
function read(state: Network.NetworkState): Connection {
  return {
    online: state.isConnected !== false,
    type: state.type === undefined ? null : String(state.type),
  };
}

export async function networkStatus(): Promise<Connection> {
  return read(await Network.getNetworkStateAsync());
}

export function watchNetwork(listener: (connection: Connection) => void): () => void {
  const subscription = Network.addNetworkStateListener((state) => listener(read(state)));
  return () => subscription.remove();
}
