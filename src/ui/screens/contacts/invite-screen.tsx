import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { acceptInvite, parseInvite, sessionState, stashInvite } from '@/functionality';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';

export default function InviteLinkScreen() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();

  useEffect(() => {
    let live = true;
    const run = async () => {
      const code = typeof token === 'string' ? parseInvite(token) : null;
      if (!code) {
        router.replace('/');
        return;
      }
      if (sessionState().status === 'signed-in') {
        try {
          const result = await acceptInvite(code);
          if (!live) return;
          if ('project' in result) {
            router.replace({ pathname: '/project/[id]', params: { id: result.project.id } });
          } else {
            router.replace('/home');
          }
        } catch (error) {
          console.warn('invite link could not be accepted:', error);
          if (live) router.replace('/home');
        }
        return;
      }
      stashInvite(code);
      router.replace('/onboarding/welcome');
    };
    void run();
    return () => {
      live = false;
    };
  }, [router, token]);

  return (
    <View style={styles.root}>
      <CircularSpinner size={28} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
