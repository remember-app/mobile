const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

const contourOf = (url: string): 'prod' | 'test' | 'local' => {
  try {
    const host = new URL(url).hostname;
    if (host === 'test-api.remember-app.fun') return 'test';
    if (host === 'api.remember-app.fun') return 'prod';
  } catch {
    // нечитаемый адрес считаем локальным
  }
  return 'local';
};

const contour = contourOf(baseUrl);

export const config = {
  contour,
  devTools: __DEV__ && contour === 'local',
  api: {
    baseUrl,
    serverOverride: process.env.EXPO_PUBLIC_API_SERVER_OVERRIDE ?? '',
    timeoutMs: 5000,
  },
} as const;
