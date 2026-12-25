import { CheckCircle2, WifiOff } from 'lucide-react-native';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNetwork } from '@/ui/hooks';
import { useImmersiveActive } from '@/ui/immersive';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Text } from '@/ui/kit/primitives/text';
import { space, useTheme } from '@/ui/theme';

const SHOWN_MS = 2400;
/** Показ полосы на всех экранах для проверки вёрстки. */
const PREVIEW = false;

type Phase = 'hidden' | 'no-network' | 'waiting' | 'checking' | 'connected';
type Shown = Exclude<Phase, 'hidden'>;

function usePhase(): Phase {
  const network = useNetwork();
  const [phase, setPhase] = useState<Phase>('hidden');

  useEffect(() => {
    if (network.status === 'offline') {
      setPhase('no-network');
      return;
    }
    if (network.status !== 'online') return;
    if (network.server === 'unreachable') {
      setPhase(network.checking ? 'checking' : 'waiting');
      return;
    }
    if (network.server === 'reachable') {
      setPhase((was) => (was === 'hidden' ? 'hidden' : 'connected'));
      return;
    }
    if (network.checking) {
      setPhase((was) => (was === 'hidden' ? 'hidden' : 'checking'));
    }
  }, [network.status, network.server, network.checking]);

  useEffect(() => {
    if (phase !== 'connected') return;
    const timer = setTimeout(() => setPhase('hidden'), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  return phase;
}

export function NetworkShell({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const phase = usePhase();
  const immersive = useImmersiveActive();
  const shown: Shown | null = immersive
    ? null
    : phase !== 'hidden'
      ? phase
      : PREVIEW
        ? 'waiting'
        : null;
  const covered = shown !== null;
  const area = useMemo(() => (covered ? { ...insets, top: space.s3 } : insets), [covered, insets]);

  return (
    <>
      {shown ? <NetworkStrip phase={shown} /> : null}
      <SafeAreaInsetsContext.Provider value={area}>{children}</SafeAreaInsetsContext.Provider>
    </>
  );
}

function NetworkStrip({ phase }: { phase: Shown }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  const noNetwork = phase === 'no-network';
  const connected = phase === 'connected';
  const label = noNetwork
    ? t('network.noNetwork')
    : connected
      ? t('network.connected')
      : phase === 'checking'
        ? t('network.connecting')
        : t('network.noServer');

  return (
    <Animated.View
      entering={FadeIn.duration(140)}
      style={[
        styles.strip,
        { paddingTop: insets.top, backgroundColor: color.surface, borderBottomColor: color.line },
      ]}
    >
      <View style={styles.row}>
        {connected ? (
          <CheckCircle2 size={14} color={color.accent} />
        ) : noNetwork ? (
          <WifiOff size={14} color={color.danger} />
        ) : (
          <CircularSpinner size={14} />
        )}
        <Text role="noteSm" tone={noNetwork ? 'danger' : 'paper'} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  strip: {
    borderBottomWidth: 1,
  },
  row: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s2,
    paddingHorizontal: space.s4,
  },
});
