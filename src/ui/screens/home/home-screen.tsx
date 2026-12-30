import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { CalendarDays, Clock, User } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { loadAvatar, loadMoreProjects, loadProjects, setProjectSort } from '@/functionality';
import type { ProjectCard as ProjectCardModel } from '@/models';
import { ProjectCardSkeleton } from '@/ui/components/feedback/skeletons';
import { ProjectCard } from '@/ui/components/project/project-card';
import { useProjects } from '@/ui/hooks';
import { useLogoPress } from '@/ui/kit/chrome/backdrop';
import { BlurBar } from '@/ui/kit/chrome/blur-bar';
import { ActionBar } from '@/ui/kit/controls/action-bar';
import { Button, IconButton } from '@/ui/kit/controls/button';
import { space } from '@/ui/theme';

const SCROLL_THRESHOLD = 16;

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pressLogo = useLogoPress();
  const [refreshing, setRefreshing] = useState(false);
  const state = useProjects();
  const cards = state.cards;
  const loading = state.status === 'loading' && cards.length === 0;
  const list = useRef<FlashListRef<ProjectCardModel>>(null);
  const anchored = useRef(false);
  const previousCount = useRef(0);
  // Пока список не встал вниз, держим его невидимым: иначе первый кадр мелькает сверху.
  const [placed, setPlaced] = useState(false);
  const chrome = useSharedValue(1);
  const [chromeShown, setChromeShown] = useState(true);
  const shownRef = useRef(true);
  const sortRef = useRef(state.sort);

  useEffect(() => {
    chrome.value = withTiming(chromeShown ? 1 : 0, { duration: 200 });
  }, [chrome, chromeShown]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const fromBottom = Math.max(0, contentSize.height - layoutMeasurement.height - contentOffset.y);
    const next = fromBottom <= SCROLL_THRESHOLD;
    if (next === shownRef.current) return;
    shownRef.current = next;
    setChromeShown(next);
  };

  const actionStyle = useAnimatedStyle(() => ({
    opacity: chrome.value,
    transform: [{ translateY: (1 - chrome.value) * 96 }],
  }));
  const topStyle = useAnimatedStyle(() => ({
    opacity: chrome.value,
    transform: [{ translateY: -(1 - chrome.value) * 72 }],
  }));
  const byDate = state.sort === 'date';

  useEffect(() => {
    void loadProjects();
  }, []);

  const running = useRef(false);
  const refresh = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setRefreshing(true);
    try {
      await Promise.allSettled([loadProjects(true), loadAvatar(true)]);
    } finally {
      running.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (cards.length === 0) {
      anchored.current = false;
      previousCount.current = 0;
      setPlaced(false);
      return;
    }
    const before = previousCount.current;
    previousCount.current = cards.length;
    // Первое появление ставит список вниз сразу, без анимации; новые карточки — с прокруткой.
    if (before === 0 || cards.length <= before) return;
    list.current?.scrollToEnd({ animated: true });
  }, [cards.length]);

  // После смены сортировки список снова встаёт вниз, туда, где начинается показ.
  useEffect(() => {
    if (sortRef.current === state.sort) return;
    sortRef.current = state.sort;
    const scroll = list.current?.getNativeScrollRef() as ScrollViewInstance | null | undefined;
    scroll?.scrollToEnd({ animated: false });
  }, [state.sort]);

  return (
    <View style={styles.root}>
      {loading ? (
        <View
          style={[styles.loading, { paddingTop: insets.top, paddingBottom: insets.bottom + 92 }]}
        >
          {[0, 1, 2].map((key) => (
            <ProjectCardSkeleton key={key} />
          ))}
        </View>
      ) : cards.length === 0 ? (
        <View style={styles.emptyFill}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('home.create')}
            onPress={() => router.navigate('/create')}
            onPressIn={() => pressLogo?.(true)}
            onPressOut={() => pressLogo?.(false)}
            style={styles.newCard}
          />
        </View>
      ) : (
        <FlashList
          ref={list}
          data={cards}
          keyExtractor={(entry) => entry.id}
          style={placed ? undefined : styles.hidden}
          onContentSizeChange={(_width, height) => {
            if (anchored.current || height <= 0) return;
            anchored.current = true;
            // Родной scrollToEnd учитывает нижний отступ под кнопкой, список внутри — нет.
            const scroll = list.current?.getNativeScrollRef() as
              | ScrollViewInstance
              | null
              | undefined;
            scroll?.scrollToEnd({ animated: false });
            requestAnimationFrame(() => setPlaced(true));
          }}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={refresh}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'flex-end',
            paddingTop: insets.top,
            paddingBottom: insets.bottom + 92,
            paddingHorizontal: space.s4,
          }}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onEndReached={() => void loadMoreProjects()}
          onEndReachedThreshold={0.6}
          renderItem={({ item }) => (
            <ProjectCard
              project={item}
              covers={item.previewUrls}
              onPress={() =>
                router.navigate({ pathname: '/project/[id]', params: { id: item.id } })
              }
            />
          )}
        />
      )}
      <BlurBar edge="top" />
      <Animated.View
        pointerEvents={chromeShown ? 'box-none' : 'none'}
        style={[styles.topLeft, { top: insets.top + space.s1 }, topStyle]}
      >
        <IconButton
          icon={byDate ? CalendarDays : Clock}
          label={byDate ? t('home.sortDate') : t('home.sortRecent')}
          tone="surface"
          size={44}
          onPress={() => setProjectSort(byDate ? 'recent' : 'date')}
        />
      </Animated.View>
      <Animated.View
        pointerEvents={chromeShown ? 'box-none' : 'none'}
        style={[styles.profile, { top: insets.top + space.s1 }, topStyle]}
      >
        <IconButton
          icon={User}
          label={t('home.profile')}
          tone="surface"
          size={44}
          onPress={() => router.navigate('/profile')}
        />
      </Animated.View>
      {loading || cards.length > 0 ? (
        <Animated.View
          pointerEvents={chromeShown ? 'box-none' : 'none'}
          style={[StyleSheet.absoluteFill, actionStyle]}
        >
          <ActionBar>
            <Button
              label={t('home.create')}
              variant="primary"
              onPress={() => router.navigate('/create')}
            />
          </ActionBar>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  emptyFill: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space.s4,
  },
  loading: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: space.s4,
    gap: space.s3,
  },
  hidden: {
    opacity: 0,
  },
  newCard: {
    width: 360,
    height: 270,
  },
  profile: {
    position: 'absolute',
    right: space.s4,
  },
  topLeft: {
    position: 'absolute',
    left: space.s4,
  },
  gap: {
    height: space.s3,
  },
});
