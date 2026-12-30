import {
  ArrowDown,
  ArrowUp,
  CopySlash,
  Image as ImageIcon,
  Mic,
  RectangleHorizontal,
  RectangleVertical,
  Video,
} from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import {
  displayName,
  type Item,
  isDuplicatesLabel,
  itemDate,
  type Label,
  type MediaKind,
  type Member,
} from '@/models';
import type { LabelId, UserId } from '@/types/id';
import { fullDay } from '@/ui/format';
import { Avatar } from '@/ui/kit/primitives/avatar';
import { Icon, type IconComponent } from '@/ui/kit/primitives/icon';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, themed, useTheme } from '@/ui/theme';
import { LabelMark } from '../common/label';

export type Orientation = 'vertical' | 'horizontal';

export type GalleryFiltersValue = {
  sort: 'new' | 'old';
  kinds: MediaKind[];
  orientations: Orientation[];
  labelIds: LabelId[];
  uploaderIds: UserId[];
  /** Дни съёмки, ключами dateKey: пусто — все дни. */
  days: string[];
  /** Выключено — скрывать кадры с меткой дублей; включено — показывать вместе со всеми. */
  duplicates: boolean;
};

export const NO_FILTERS: GalleryFiltersValue = {
  sort: 'new',
  kinds: [],
  orientations: [],
  labelIds: [],
  uploaderIds: [],
  days: [],
  duplicates: false,
};

/** Ключ дня в местном времени: по нему день ищется в фильтре дат. */
export function dateKey(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

/** Дни воспоминания: от начала события до конца включительно. */
export function memoryDays(start: Date, end: Date | null): Date[] {
  const last = end ?? start;
  const days: Date[] = [];
  const at = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const endAt = new Date(last.getFullYear(), last.getMonth(), last.getDate());
  while (at.getTime() <= endAt.getTime()) {
    days.push(new Date(at));
    at.setDate(at.getDate() + 1);
  }
  return days;
}

export function filterItems(
  items: readonly Item[],
  filters: GalleryFiltersValue,
  duplicatesLabelId?: LabelId,
): Item[] {
  return items.filter((item) => {
    if (filters.kinds.length > 0 && !filters.kinds.includes(item.kind)) return false;
    const size = item.media.meta.dimensions;
    if (size && filters.orientations.length > 0) {
      const vertical = size.height >= size.width;
      if (!filters.orientations.includes(vertical ? 'vertical' : 'horizontal')) return false;
    }
    if (
      filters.labelIds.length > 0 &&
      !item.labelIds.some((labelId) => filters.labelIds.includes(labelId))
    ) {
      return false;
    }
    if (
      filters.uploaderIds.length > 0 &&
      (!item.uploader || !filters.uploaderIds.includes(item.uploader.id))
    ) {
      return false;
    }
    if (filters.days.length > 0 && !filters.days.includes(dateKey(itemDate(item)))) return false;
    // Кнопка дублей: выключена — помеченные кадры исключены, включена — показываются как все.
    // Явно выбранная метка сильнее: тогда показываем только её кадры, даже с выключенной кнопкой.
    if (
      duplicatesLabelId !== undefined &&
      !filters.duplicates &&
      !filters.labelIds.includes(duplicatesLabelId) &&
      item.labelIds.includes(duplicatesLabelId)
    ) {
      return false;
    }
    return true;
  });
}

/** Порядок показа в сетке: «new» кладёт новые кадры к нижнему краю, «old» — наоборот. */
export function orderItems(items: readonly Item[], sort: GalleryFiltersValue['sort']): Item[] {
  return [...items].sort((left, right) => {
    const delta = itemDate(left).getTime() - itemDate(right).getTime();
    const byId = left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    const ascending = delta !== 0 ? delta : byId;
    return sort === 'new' ? ascending : -ascending;
  });
}

export function isFiltered(value: GalleryFiltersValue): boolean {
  return (
    value.sort !== NO_FILTERS.sort ||
    value.kinds.length > 0 ||
    value.orientations.length > 0 ||
    value.labelIds.length > 0 ||
    value.uploaderIds.length > 0 ||
    value.days.length > 0 ||
    value.duplicates
  );
}

type KindOption = { value: MediaKind; icon: IconComponent; label: string };
type OrientationOption = { value: Orientation; icon: IconComponent; label: string };

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
}

export type GalleryFilterFields = {
  labels: boolean;
  uploaders: boolean;
  duplicates?: boolean;
};

export const ALL_FILTER_FIELDS: GalleryFilterFields = {
  labels: true,
  uploaders: true,
  duplicates: true,
};

export function GalleryFiltersPanel({
  value,
  labels,
  members,
  dates,
  fields = ALL_FILTER_FIELDS,
  onChange,
}: {
  value: GalleryFiltersValue;
  labels: Label[];
  members: Member[];
  /** Дни, доступные для выбора: без них полоска дат не рисуется. */
  dates?: readonly Date[];
  fields?: GalleryFilterFields;
  onChange: (next: GalleryFiltersValue) => void;
}) {
  const { t } = useTranslation();
  const { color } = useTheme();
  const styles = useStyles();
  const set = <K extends keyof GalleryFiltersValue>(key: K, next: GalleryFiltersValue[K]) =>
    onChange({ ...value, [key]: next });
  const kinds: KindOption[] = [
    { value: 'photo', icon: ImageIcon, label: t('filter.photo') },
    { value: 'video', icon: Video, label: t('filter.video') },
    { value: 'audio', icon: Mic, label: t('filter.audio') },
  ];
  const orientations: OrientationOption[] = [
    { value: 'vertical', icon: RectangleVertical, label: t('filter.vertical') },
    { value: 'horizontal', icon: RectangleHorizontal, label: t('filter.horizontal') },
  ];
  // Скрывать нечего, пока метки дублей нет: блок тогда неактивен.
  const duplicates = labels.find(isDuplicatesLabel);

  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={value.sort === 'new' ? t('filter.newest') : t('filter.oldest')}
          hitSlop={8}
          onPress={() => set('sort', value.sort === 'new' ? 'old' : 'new')}
          style={[styles.side, styles.start]}
        >
          <Icon
            icon={value.sort === 'new' ? ArrowDown : ArrowUp}
            size={16}
            stroke={2.3}
            color={color.paper}
          />
        </Pressable>
        <Text role="control" tone="paper">
          {t('filter.title')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('filter.reset')}
          hitSlop={8}
          onPress={() => onChange(NO_FILTERS)}
          style={[styles.side, styles.end]}
        >
          <Text role="meta" tone="paper">
            {t('filter.reset')}
          </Text>
        </Pressable>
      </View>
      <View style={styles.controls}>
        <IconGroup
          label={t('filter.kind')}
          options={kinds}
          selected={value.kinds}
          onToggle={(kind) => set('kinds', toggle(value.kinds, kind))}
        />
        {fields.duplicates ? (
          <IconGroup
            label={t('filter.duplicates')}
            options={[
              {
                value: 'duplicates',
                icon: CopySlash,
                label: t('filter.duplicates'),
                disabled: !duplicates,
              },
            ]}
            selected={value.duplicates ? ['duplicates'] : []}
            onToggle={() => set('duplicates', !value.duplicates)}
          />
        ) : null}
        <IconGroup
          label={t('filter.orientation')}
          options={orientations}
          selected={value.orientations}
          onToggle={(orientation) => set('orientations', toggle(value.orientations, orientation))}
        />
      </View>
      {dates && dates.length > 0 ? (
        <ScrollRow label={t('filter.dates')}>
          {dates.map((date, index) => {
            const previous = dates[index - 1];
            const nextMonth =
              previous !== undefined &&
              (previous.getFullYear() !== date.getFullYear() ||
                previous.getMonth() !== date.getMonth());
            const key = dateKey(date);
            const on = value.days.includes(key);
            return (
              <Pressable
                key={key}
                accessibilityRole="togglebutton"
                accessibilityLabel={fullDay(date)}
                accessibilityState={{ checked: on }}
                onPress={() => set('days', toggle(value.days, key))}
                style={[
                  styles.dayCell,
                  nextMonth && styles.dayGap,
                  { borderColor: on ? color.paper : color.line },
                ]}
              >
                <Text role="bodySm" tone="paper">
                  {date.getDate()}
                </Text>
              </Pressable>
            );
          })}
        </ScrollRow>
      ) : null}
      {fields.uploaders ? (
        <ScrollRow label={t('filter.uploader')}>
          {members.map((member) => {
            const on = value.uploaderIds.includes(member.userId);
            const label = displayName(member.name, member.username);
            return (
              <Pressable
                key={member.userId}
                accessibilityRole="togglebutton"
                accessibilityLabel={label}
                accessibilityState={{ checked: on }}
                onPress={() => set('uploaderIds', toggle(value.uploaderIds, member.userId))}
                style={[styles.avatarCell, { borderColor: on ? color.paper : 'transparent' }]}
              >
                <Avatar name={label} size={36} uri={member.avatarUrl} />
              </Pressable>
            );
          })}
        </ScrollRow>
      ) : null}
      {fields.labels ? (
        <ScrollRow label={t('filter.labels')}>
          {labels.map((label) => {
            const on = value.labelIds.includes(label.id);
            return (
              <Pressable
                key={label.id}
                accessibilityRole="togglebutton"
                accessibilityLabel={label.name}
                accessibilityState={{ checked: on }}
                onPress={() => set('labelIds', toggle(value.labelIds, label.id))}
                style={[styles.labelCell, { borderColor: on ? color.paper : 'transparent' }]}
              >
                <LabelMark tint={label.color} size={30} />
              </Pressable>
            );
          })}
        </ScrollRow>
      ) : null}
    </View>
  );
}

function IconGroup<T extends string>({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: { value: T; icon: IconComponent; label: string; disabled?: boolean }[];
  selected: T[];
  onToggle: (value: T) => void;
}) {
  const { color } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.group} accessibilityLabel={label}>
      {options.map((option) => {
        const on = selected.includes(option.value);
        return (
          <Pressable
            key={option.value}
            accessibilityRole="togglebutton"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: on, disabled: option.disabled }}
            disabled={option.disabled}
            onPress={() => onToggle(option.value)}
            style={styles.iconCell}
          >
            <Icon
              icon={option.icon}
              size={22}
              stroke={2.2}
              color={option.disabled ? color.faint : on ? color.paper : color.muted}
              fill={on ? color.paper : 'none'}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function ScrollRow({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.rowBlock} accessibilityLabel={label}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowContent}
      >
        {children}
      </ScrollView>
    </View>
  );
}

const useStyles = themed(({ color }) =>
  StyleSheet.create({
    panel: {
      flex: 1,
      padding: space.s4,
      gap: space.s3,
    },
    head: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    side: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
    },
    start: {
      flex: 1,
      justifyContent: 'flex-start',
    },
    end: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    controls: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.s2,
    },
    group: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s1,
      padding: space.s1,
      backgroundColor: color.raise,
      borderRadius: radius.pill,
    },
    iconCell: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
    },
    rowBlock: {
      height: 56,
      justifyContent: 'center',
      paddingHorizontal: space.s2,
      backgroundColor: color.raise,
      borderRadius: radius.field,
    },
    rowContent: {
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.s2,
      paddingHorizontal: space.s1,
    },
    avatarCell: {
      padding: 2,
      borderWidth: 2,
      borderRadius: radius.pill,
    },
    labelCell: {
      padding: 2,
      borderWidth: 2,
      borderRadius: 12,
    },
    dayCell: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderRadius: 12,
      backgroundColor: color.surface,
    },
    dayGap: {
      marginLeft: space.s2,
    },
  }),
);
