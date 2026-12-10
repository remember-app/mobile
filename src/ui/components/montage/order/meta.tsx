import { RectangleHorizontal, RectangleVertical } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { MontagePreferenceCatalog } from '@/models';
import type { Language } from '@/types/language';
import { DescriptionField } from '@/ui/components/forms/description-field';
import { duration } from '@/ui/format';
import { Field } from '@/ui/kit/controls/field';
import { Segment } from '@/ui/kit/controls/segment';
import { Slider } from '@/ui/kit/controls/slider';
import { Card } from '@/ui/kit/primitives/card';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, themed, useTheme } from '@/ui/theme';

import { AdvancedSheet } from './advanced';
import { type Change, type Draft, OrderPage, OrderScroll, type Orientation } from './wizard';

export function MetaPage({
  draft,
  defaultName,
  eventDescription,
  onEventDescription,
  onEventDescriptionDone,
  catalog,
  language,
  targetMax,
  onChange,
  width,
  height,
  top,
  bottom,
}: {
  draft: Draft;
  defaultName: string;
  eventDescription: string;
  onEventDescription: (value: string) => void;
  onEventDescriptionDone: () => void;
  catalog: MontagePreferenceCatalog | null;
  language: Language;
  targetMax: number;
  onChange: Change;
  width: number;
  height: number;
  top: number;
  bottom: number;
}) {
  const { t } = useTranslation();
  const { color } = useTheme();
  const styles = useStyles();
  const [advanced, setAdvanced] = useState(false);
  return (
    <OrderPage width={width} height={height}>
      <OrderScroll top={top} bottom={bottom}>
        <Field
          label={t('montage.order.movieName')}
          value={draft.name}
          onChangeText={(name) => onChange({ name })}
          placeholder={defaultName}
          maxLength={200}
        />
        <Slider
          label={t('montage.order.duration')}
          value={draft.targetSeconds}
          onChange={(targetSeconds) => onChange({ targetSeconds })}
          min={10}
          max={targetMax}
          valueLabel={duration(draft.targetSeconds)}
          minLabel={duration(10)}
          maxLabel={duration(targetMax)}
        />
        <Segment<Orientation>
          label={t('montage.order.orientation')}
          hideLabel
          options={[
            {
              value: 'portrait',
              label: t('montage.order.vertical'),
              icon: RectangleVertical,
            },
            {
              value: 'landscape',
              label: t('montage.order.horizontal'),
              icon: RectangleHorizontal,
            },
          ]}
          value={draft.orientation}
          onChange={(orientation) => onChange({ orientation })}
        />
        <DescriptionField
          value={eventDescription}
          onChangeText={onEventDescription}
          onEndEditing={onEventDescriptionDone}
        />
        <Field
          label={t('montage.order.promptTitle')}
          value={draft.prompt}
          onChangeText={(prompt) => onChange({ prompt })}
          placeholder={t('montage.order.promptPlaceholder')}
          multiline
          scrollEnabled={false}
          maxLength={4000}
          style={styles.note}
        />
        <Card
          onPress={() => setAdvanced(true)}
          label={t('montage.order.advanced')}
          style={styles.advanced}
        >
          <Text role="row">{t('montage.order.advanced')}</Text>
          <View style={[styles.count, { backgroundColor: color.raise }]}>
            <Text role="meta">{draft.preferences.length}</Text>
          </View>
        </Card>
      </OrderScroll>
      <AdvancedSheet
        visible={advanced}
        onClose={() => setAdvanced(false)}
        catalog={catalog}
        selected={draft.preferences}
        language={language}
        onChange={(preferences) => onChange({ preferences })}
      />
    </OrderPage>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    note: {
      textAlignVertical: 'top',
    },
    advanced: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.s4,
    },
    count: {
      minWidth: 28,
      height: 28,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: space.s1,
    },
  }),
);
