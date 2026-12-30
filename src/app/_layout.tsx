import 'react-native-gesture-handler';

import { Onest_400Regular } from '@expo-google-fonts/onest/400Regular';
import { Onest_500Medium } from '@expo-google-fonts/onest/500Medium';
import { Onest_600SemiBold } from '@expo-google-fonts/onest/600SemiBold';
import { Onest_700Bold } from '@expo-google-fonts/onest/700Bold';
import { useFonts } from '@expo-google-fonts/onest/useFonts';
import { Unbounded_600SemiBold } from '@expo-google-fonts/unbounded/600SemiBold';
import { Unbounded_700Bold } from '@expo-google-fonts/unbounded/700Bold';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { LucideProvider } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  currentToken,
  loadProjects,
  onPushOpened,
  onPushReceived,
  type PushPayload,
  startApp,
} from '@/functionality';
import { refreshScreen } from '@/functionality/screen-refresh';
import { readLanguage, writeLanguage } from '@/functionality/settings/language';
import { watchAppActive } from '@/integrations/app-state';
import type { ProjectId } from '@/types/id';
import { maybeCloseOpenRows } from '@/ui/components/common/swipe-row';
import { NetworkIndicator } from '@/ui/components/feedback/network-indicator';
import { useSession } from '@/ui/hooks';
import { applyLanguage } from '@/ui/i18n';
import { ScreenSkin } from '@/ui/kit/chrome/backdrop';
import { preloadWallpapers } from '@/ui/kit/internal/wallpaper';
import { lockPortrait } from '@/ui/orientation';
import { useTheme } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();
lockPortrait();

/** Приложение уже запущено в этом JS-процессе: повторный вход экрана не ждёт загрузку заново. */
let booted = false;

/** Route groups like `(account)` are invisible in the URL, so they must not reach the wallpaper. */
function withoutGroups(name: string): string {
  return name.replace(/\([^)]*\)\//g, '');
}

export default function RootLayout() {
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();
  const accountLanguage = 'account' in session ? session.account.language : null;
  const [ready, setReady] = useState(booted);
  const languageSynced = useRef(false);
  const [loaded] = useFonts({
    Onest_400Regular,
    Onest_500Medium,
    Onest_600SemiBold,
    Onest_700Bold,
    Unbounded_600SemiBold,
    Unbounded_700Bold,
  });

  useEffect(() => {
    if (!booted) {
      void Promise.all([startApp(), preloadWallpapers()]).finally(() => {
        booted = true;
        setReady(true);
      });
    }
    void readLanguage().then((stored) => {
      if (!languageSynced.current) void applyLanguage(stored);
    });
  }, []);

  useEffect(() => {
    if (!accountLanguage) return;
    languageSynced.current = true;
    void writeLanguage(accountLanguage);
    void applyLanguage(accountLanguage);
  }, [accountLanguage]);

  useEffect(() => {
    if (loaded && ready) void SplashScreen.hideAsync();
  }, [loaded, ready]);

  // Возврат из фона не должен возвращать экран загрузки поверх уже открытого приложения.
  useEffect(() => {
    if (!loaded || !ready) return;
    return watchAppActive((active) => {
      if (active) void SplashScreen.hideAsync();
    });
  }, [loaded, ready]);

  useEffect(() => {
    if (!loaded || !ready) return;
    const refreshInvite = (payload: PushPayload) => {
      if (payload.kind === 'invite' && currentToken()) void loadProjects(true);
    };
    const stopReceived = onPushReceived(refreshInvite);
    const stopOpened = onPushOpened((payload) => {
      refreshInvite(payload);
      if (payload.projectId) {
        router.navigate({ pathname: '/project/[id]', params: { id: payload.projectId } });
      }
    });
    return () => {
      stopReceived();
      stopOpened();
    };
  }, [loaded, ready, router]);

  useEffect(() => {
    if (!ready) return;
    refreshScreen(pathname);
  }, [pathname, ready]);

  if (!loaded || !ready) return null;

  const base = theme.name === 'dark' ? DarkTheme : DefaultTheme;
  const navigation = {
    ...base,
    colors: { ...base.colors, background: 'transparent', card: theme.color.ink },
  };

  return (
    <KeyboardProvider>
      <GestureHandlerRootView style={[styles.root, { backgroundColor: theme.color.ink }]}>
        <LucideProvider strokeWidth={2.2}>
          <SafeAreaProvider>
            <BottomSheetModalProvider>
              <StatusBar style={theme.name === 'dark' ? 'light' : 'dark'} />
              <ThemeProvider value={navigation}>
                <View
                  style={styles.root}
                  onStartShouldSetResponderCapture={(event) => {
                    maybeCloseOpenRows(event.nativeEvent.pageX, event.nativeEvent.pageY);
                    return false;
                  }}
                >
                  <Stack
                    screenOptions={{
                      headerShown: false,
                      animation: 'slide_from_right',
                      animationDuration: 220,
                      contentStyle: { backgroundColor: 'transparent' },
                    }}
                    screenLayout={({ route, children }) => (
                      <ScreenSkin
                        routeName={withoutGroups(route.name)}
                        projectId={(route.params as { id?: ProjectId } | undefined)?.id}
                      >
                        {children}
                      </ScreenSkin>
                    )}
                  />
                  <NetworkIndicator />
                </View>
              </ThemeProvider>
            </BottomSheetModalProvider>
          </SafeAreaProvider>
        </LucideProvider>
      </GestureHandlerRootView>
    </KeyboardProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
