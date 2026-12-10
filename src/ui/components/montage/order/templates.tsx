import { Clapperboard } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import type { MontageTemplate } from '@/models';
import type { Language } from '@/types/language';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Card } from '@/ui/kit/primitives/card';
import { Image } from '@/ui/kit/primitives/image';
import { Text } from '@/ui/kit/primitives/text';
import { space, themed, useTheme } from '@/ui/theme';

import { OrderPage, OrderScroll } from './wizard';

const ON_PHOTO = '#ffffff';
const ON_PHOTO_QUIET = 'rgba(255,255,255,0.78)';

export function TemplatesPage({
  templates,
  language,
  chosenId,
  covers,
  onChoose,
  width,
  height,
  top,
  bottom,
}: {
  templates: MontageTemplate[] | null;
  language: Language;
  chosenId: string | null;
  covers: readonly string[];
  onChoose: (template: MontageTemplate) => void;
  width: number;
  height: number;
  top: number;
  bottom: number;
}) {
  const { color } = useTheme();
  const styles = useStyles();

  return (
    <OrderPage width={width} height={height}>
      <OrderScroll top={top} bottom={bottom}>
        {templates === null ? (
          <View style={styles.centre}>
            <CircularSpinner size={32} />
          </View>
        ) : (
          <View style={styles.templateGrid}>
            {templates.map((template) => {
              const text = template.about[language];
              const chosen = chosenId === template.id;
              const cover = template.coverUrl ?? thumbOf(covers, template.id);
              return (
                <Card
                  key={template.id}
                  clip
                  onPress={() => onChoose(template)}
                  label={text.name}
                  style={[styles.template, chosen ? { borderColor: color.accent } : null]}
                >
                  {cover ? (
                    <Image
                      source={cover}
                      style={[StyleSheet.absoluteFill, styles.templatePhoto]}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, styles.templateEmpty]}>
                      <Clapperboard size={28} color={color.muted} />
                    </View>
                  )}
                  <View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, styles.templateScrim]}
                  />
                  <View style={styles.templateFoot}>
                    <Text role="row" numberOfLines={1} style={styles.onPhoto}>
                      {text.name}
                    </Text>
                    <Text role="metaSm" numberOfLines={2} style={styles.onPhotoQuiet}>
                      {text.description}
                    </Text>
                  </View>
                </Card>
              );
            })}
          </View>
        )}
      </OrderScroll>
    </OrderPage>
  );
}

function thumbOf(covers: readonly string[], id: string): string | null {
  if (covers.length === 0) return null;
  let hash = 2166136261;
  for (const character of id) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return covers[(hash >>> 0) % covers.length] ?? null;
}

const useStyles = themed(() =>
  StyleSheet.create({
    centre: {
      alignItems: 'center',
      paddingVertical: space.s5,
    },
    templateGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: space.s2,
    },
    template: {
      flexGrow: 1,
      flexBasis: '45%',
      height: 150,
      padding: 0,
    },
    templatePhoto: {
      opacity: 0.65,
    },
    templateEmpty: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    templateScrim: {
      experimental_backgroundImage: `linear-gradient(to top, rgba(0,0,0,0.78), rgba(0,0,0,0.05))`,
    },
    templateFoot: {
      marginTop: 'auto',
      padding: space.s3,
      gap: space.s1,
    },
    onPhoto: {
      color: ON_PHOTO,
    },
    onPhotoQuiet: {
      color: ON_PHOTO_QUIET,
    },
  }),
);
