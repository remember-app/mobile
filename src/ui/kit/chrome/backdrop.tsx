import { Image } from 'expo-image';
import { createContext, type ReactNode, useContext } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import type { ProjectId } from '@/types/id';
import { useGallery, useMontages, useMovies, useProjects } from '@/ui/hooks';
import { useTheme } from '@/ui/theme';

import { wallpaperFor } from '../internal/wallpaper';

const CANVAS_W = 2160;
const CANVAS_H = 4680;
const LOGO_BOX = 800;

type PressLogo = (pressed: boolean) => void;
const LogoPress = createContext<PressLogo | null>(null);

export function useLogoPress(): PressLogo | null {
  return useContext(LogoPress);
}

/**
 * Фон конкретного экрана: лежит внутри экрана, поэтому при переходе уезжает
 * вместе с ним, а не меняется под ним.
 */
export function ScreenSkin({
  routeName,
  projectId,
  children,
}: {
  routeName: string;
  projectId?: ProjectId;
  children: ReactNode;
}) {
  const { name } = useTheme();
  const projects = useProjects();
  const { width, height } = useWindowDimensions();
  const movies = useMovies(projectId);
  const montages = useMontages(projectId);
  const gallery = useGallery(projectId);
  const { base, state } = wallpaperFor(
    routeName,
    projectId,
    projects.cards,
    movies.items,
    montages.items,
    gallery.items,
  );
  // логотип занимает ту же долю полотна, что и на запечённых фонах
  const logo = LOGO_BOX * Math.max(width / CANVAS_W, height / CANVAS_H);
  const press = useSharedValue(0);
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.02 }] }));
  const onLogoPress: PressLogo = (pressed) => {
    press.value = pressed ? 1 : 0;
  };

  return (
    <View style={styles.skin}>
      {name === 'dark' && base !== null ? (
        <Image
          source={base}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory"
          allowDownscaling={false}
          pointerEvents="none"
        />
      ) : null}
      {name === 'dark' && state !== null ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.logo,
            {
              left: (width - logo) / 2,
              top: (height - logo) / 2,
              width: logo,
              height: logo,
            },
            logoStyle,
          ]}
        >
          <Image
            source={state}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="memory"
          />
        </Animated.View>
      ) : null}
      <LogoPress.Provider value={onLogoPress}>{children}</LogoPress.Provider>
    </View>
  );
}

/** Прозрачная область поверх логотипа фона: сам логотип рисует ScreenSkin. */
export function ScreenLogoButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { name } = useTheme();
  const { width, height } = useWindowDimensions();
  const press = useLogoPress();
  if (name !== 'dark') return null;
  const logo = LOGO_BOX * Math.max(width / CANVAS_W, height / CANVAS_H);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={() => press?.(true)}
      onPressOut={() => press?.(false)}
      style={{
        position: 'absolute',
        left: (width - logo) / 2,
        top: (height - logo) / 2,
        width: logo,
        height: logo,
      }}
    />
  );
}

const styles = StyleSheet.create({
  skin: { flex: 1 },
  logo: { position: 'absolute' },
});
