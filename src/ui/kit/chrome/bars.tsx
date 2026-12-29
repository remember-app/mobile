import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { height, radius, space, themed, type, useTheme } from '@/ui/theme';
import { areaSight } from '../controls/field';
import { BoardScrollContext } from '../internal/board-scroll';
import { Text, TYPE_MOST } from '../primitives/text';
import { HeaderTitle } from './header-title';
import { KeyboardScroll } from './keyboard-scroll';

function useMeasured(): [number, (event: LayoutChangeEvent) => void] {
  const [height, setHeight] = useState(0);
  return [height, (event) => setHeight(event.nativeEvent.layout.height)];
}
type BoardProps = {
  bar?: ReactNode;
  heading?: ReactNode;
  footer?: ReactNode;
  body?: StyleProp<ViewStyle>;
  list?: (edges: { head: ReactNode; foot: ReactNode }) => ReactNode;
  refresh?: () => unknown;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};
const FIELD_BOX = space.s3;
export const pageBody = {
  paddingHorizontal: space.s5,
  paddingTop: space.s5,
  paddingBottom: space.s7,
  gap: space.s4,
} as const;
export function Board({ bar, heading, footer, body, list, refresh, children, style }: BoardProps) {
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    if (!refresh || refreshing) return;
    setRefreshing(true);
    void Promise.resolve(refresh()).finally(() => setRefreshing(false));
  };
  const { fontScale, height: tall } = useWindowDimensions();
  const styles = useStyles();
  const [top, onTop] = useMeasured();
  const [lead, onLead] = useMeasured();
  const [foot, onFoot] = useMeasured();
  const [room, onRoom] = useMeasured();
  const line = type.body.lineHeight * Math.min(fontScale, TYPE_MOST);
  const barTall = bar ? top : 0;
  const leadTall = heading ? lead : 0;
  const pinned = tall === 0 || barTall + leadTall + (footer ? foot : 0) + line <= tall - insets.top;
  const ready = room > 0;
  const stands = pinned && (!ready || barTall + line <= room);
  const leads =
    stands &&
    (!heading || !ready || barTall + leadTall + FIELD_BOX * 2 + areaSight(fontScale) <= room);
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const offset = useRef(0);
  const follow = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  };
  const scrollBy = useCallback((delta: number) => {
    offset.current = Math.max(0, offset.current + delta);
    scroll.current?.scrollTo({ y: offset.current, animated: false });
  }, []);
  const boardScroll = useMemo(() => ({ scrollBy }), [scrollBy]);
  const head = bar ? <View onLayout={onTop}>{bar}</View> : null;
  const under = heading ? <View onLayout={onLead}>{heading}</View> : null;
  const scrolled =
    (!stands && head) || (!leads && under) ? (
      <>
        {stands ? null : head}
        {leads ? null : under}
      </>
    ) : null;
  const tail = footer ? <View onLayout={onFoot}>{footer}</View> : null;
  return (
    <BoardScrollContext.Provider value={boardScroll}>
      <View style={[styles.board, list ? null : styles.stands, { paddingTop: insets.top }, style]}>
        <View style={[styles.room, list ? null : styles.stands]} onLayout={onRoom}>
          {stands ? head : null}
          {leads ? under : null}
          {list ? (
            <View style={styles.room}>{list({ head: scrolled, foot: pinned ? null : tail })}</View>
          ) : (
            <KeyboardScroll
              ref={scroll}
              style={styles.room}
              contentContainerStyle={styles.grow}
              alwaysBounceVertical={Boolean(refresh)}
              refreshControl={
                refresh ? (
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={color.muted}
                  />
                ) : undefined
              }
              onScroll={follow}
              scrollEventThrottle={16}
            >
              {scrolled}
              <View style={[styles.grow, body]}>{children}</View>
              {pinned ? null : tail}
            </KeyboardScroll>
          )}
        </View>
        {pinned ? tail : null}
        {list ? children : null}
      </View>
    </BoardScrollContext.Provider>
  );
}

export function AppBar({
  title,
  subtitle,
  variant = 'inner',
  left,
  right,
  tight,
  style,
}: {
  title: string;
  subtitle?: string;
  variant?: 'root' | 'inner' | 'live';
  left?: ReactNode;
  right?: ReactNode;
  tight?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const inner = variant !== 'root';
  return (
    <View style={[styles.bar, inner ? styles.barInner : null, style]}>
      {inner ? (
        <View style={[styles.side, styles.sideLeft]}>{left}</View>
      ) : left ? (
        <View>{left}</View>
      ) : null}
      <View style={[styles.barWords, inner ? styles.wordsCentre : null]}>
        {inner ? (
          <View style={styles.box}>
            <HeaderTitle title={title} minWidth={tight ? 0 : undefined} />
          </View>
        ) : (
          <Text accessibilityRole="header" role="displaySm">
            {title}
          </Text>
        )}
        {subtitle ? <Text role="meta">{subtitle}</Text> : null}
      </View>
      {inner ? <View style={[styles.side, styles.sideRight]}>{right}</View> : right}
    </View>
  );
}
const useStyles = themed(({ color }) =>
  StyleSheet.create({
    board: { flex: 1 },
    stands: { justifyContent: 'flex-end' },
    room: { flex: 1 },
    grow: { flexGrow: 1 },
    bar: {
      minHeight: height.bar,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s3,
      paddingHorizontal: space.s4,
    },
    barInner: { gap: space.s2 },
    side: { width: 44, flexDirection: 'row', alignItems: 'center', gap: space.s1 },
    sideLeft: { justifyContent: 'flex-start' },
    sideRight: { justifyContent: 'flex-end' },
    barWords: { flex: 1, minWidth: 0, gap: 2 },
    wordsCentre: { alignItems: 'center' },
    box: {
      minHeight: 44,
      maxWidth: '100%',
      flexShrink: 1,
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: color.line,
      borderRadius: radius.pill,
      backgroundColor: color.surface,
    },
  }),
);
