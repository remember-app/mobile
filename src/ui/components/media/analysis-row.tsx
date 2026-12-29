import { Gem, Star } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Analysis } from '@/models';
import { scoreColor } from '@/ui/format';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space } from '@/ui/theme';

export function AnalysisRow({
  source,
  group,
  analysis,
  status,
  error,
  onPress,
}: {
  source: string | null;
  group?: string | null;
  analysis: Analysis | null;
  status: string;
  error?: string | null;
  onPress?: () => void;
}) {
  const importance = analysis?.scoreImportance;
  const quality = analysis?.scoreQuality;
  const face = (
    <>
      <View style={styles.file}>
        {source ? (
          <Image
            source={source}
            group={group}
            style={styles.thumb}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.thumb, styles.emptyThumb]} />
        )}
        {importance !== undefined || quality !== undefined ? (
          <View style={styles.scores}>
            {importance !== undefined ? (
              <View style={styles.score}>
                <Star size={11} color={scoreColor(importance)} />
                <Text role="noteSm" style={{ color: scoreColor(importance) }}>
                  {importance.toFixed(1)}
                </Text>
              </View>
            ) : null}
            {quality !== undefined ? (
              <View style={styles.score}>
                <Gem size={11} color={scoreColor(quality)} />
                <Text role="noteSm" style={{ color: scoreColor(quality) }}>
                  {quality.toFixed(1)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.words}>
        {analysis ? (
          <Text role="body">{analysis.summary}</Text>
        ) : (
          <Text role="body" tone="muted">
            {status}
          </Text>
        )}
        {!analysis && error ? (
          <Text role="hint" tone="danger">
            {error}
          </Text>
        ) : null}
      </View>
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.row}>
      {face}
    </Pressable>
  ) : (
    <View style={styles.row}>{face}</View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s3,
    paddingVertical: space.s2,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: radius.tile,
  },
  emptyThumb: {
    backgroundColor: 'rgba(128,128,128,0.18)',
  },
  file: {
    alignItems: 'center',
    gap: space.s1,
    marginTop: 2,
  },
  scores: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s2,
  },
  score: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  words: {
    flex: 1,
    minWidth: 0,
  },
});
