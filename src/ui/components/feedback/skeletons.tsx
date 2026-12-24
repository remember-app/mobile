import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { PHOTO_COLUMNS, PHOTO_GAP } from '@/ui/components/media/photo-grid';
import { Card } from '@/ui/kit/primitives/card';
import { Skeleton } from '@/ui/kit/primitives/skeleton';
import { radius, space, themed } from '@/ui/theme';

export function ProjectCardSkeleton() {
  const { width } = useWindowDimensions();
  const cardWidth = width - space.s4 * 2;
  return <Skeleton width={cardWidth} height={Math.round(cardWidth * 0.75)} round={radius.card} />;
}

export function GallerySkeleton({ top, bottom }: { top: number; bottom: number }) {
  const { width } = useWindowDimensions();
  const styles = useStyles();
  const pitch = width / PHOTO_COLUMNS;
  return (
    <View style={[styles.grid, { paddingTop: top, paddingBottom: bottom }]}>
      {Array.from({ length: 18 }, (_, index) => (
        <View
          key={index}
          style={{ width: pitch, height: pitch, paddingRight: PHOTO_GAP, paddingBottom: PHOTO_GAP }}
        >
          <Skeleton width="100%" height="100%" round={radius.tile} />
        </View>
      ))}
    </View>
  );
}

export function MemberRowsSkeleton({ rows = 4 }: { rows?: number }) {
  const styles = useStyles();
  return (
    <Card style={styles.cardPad}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.member}>
          <Skeleton width={44} height={44} round={22} />
          <View style={styles.words}>
            <Skeleton width="45%" height={13} round={6} />
            <Skeleton width="30%" height={11} round={6} />
          </View>
          <Skeleton width={22} height={22} round={11} />
        </View>
      ))}
    </Card>
  );
}

export function LabelRowsSkeleton({ rows = 4 }: { rows?: number }) {
  const styles = useStyles();
  return (
    <Card style={styles.cardPad}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.labelRow}>
          <Skeleton width={30} height={30} round={8} />
          <Skeleton width="42%" height={14} round={6} />
          <View style={styles.grow} />
          <Skeleton width={22} height={12} round={6} />
        </View>
      ))}
    </Card>
  );
}

export function StatsSkeleton() {
  const styles = useStyles();
  return (
    <Card style={styles.stats}>
      {Array.from({ length: 3 }, (_, index) => (
        <View key={index} style={styles.stat}>
          <Skeleton width={68} height={68} round={34} />
          <Skeleton width={42} height={12} round={6} />
        </View>
      ))}
    </Card>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    grid: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignContent: 'flex-end',
    },
    cardPad: {
      paddingHorizontal: space.s4,
    },
    member: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s3,
    },
    words: {
      flex: 1,
      gap: space.s1,
    },
    labelRow: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s3,
    },
    grow: {
      flex: 1,
    },
    stats: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      paddingVertical: space.s4,
    },
    stat: {
      alignItems: 'center',
      gap: space.s2,
    },
  }),
);
