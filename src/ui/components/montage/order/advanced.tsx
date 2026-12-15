import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';

import type { MontagePreference, MontagePreferenceCatalog, MontagePreferenceGroup } from '@/models';
import type { Language } from '@/types/language';
import { BottomSheet } from '@/ui/kit/chrome/bottom-sheet';
import { Button } from '@/ui/kit/controls/button';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Divider } from '@/ui/kit/primitives/bits';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, themed, useTheme } from '@/ui/theme';

const MAX_OPTIONS = 4;
const OPTION_HEIGHT = 44;
const PAGER_HEIGHT = OPTION_HEIGHT + space.s3 + OPTION_HEIGHT * 2 + space.s2;

export function AdvancedSheet({
  visible,
  onClose,
  catalog,
  selected,
  language,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  catalog: MontagePreferenceCatalog | null;
  selected: readonly string[];
  language: Language;
  onChange: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);
  const page = useRef(0);

  const chosen = useMemo(() => new Set(selected), [selected]);
  const groups = catalog?.groups ?? [];
  const answered = (groupId: string, set: ReadonlySet<string>) =>
    (catalog?.preferences ?? []).some(
      (preference) => preference.groupId === groupId && set.has(preference.id),
    );
  const openGroups = groups.filter((group) => !answered(group.id, chosen));
  const allAnswered = groups.length > 0 && openGroups.length === 0;
  const picked = catalog ? catalog.preferences.filter((one) => chosen.has(one.id)) : [];

  const settle = (index: number) => {
    page.current = Math.max(0, Math.min(openGroups.length - 1, index));
  };

  const moveTo = (index: number) => {
    settle(index);
    pager.current?.scrollTo({ x: page.current * width, animated: true });
  };

  useEffect(() => {
    if (allAnswered || openGroups.length === 0 || width === 0) return;
    const target = Math.min(page.current, openGroups.length - 1);
    page.current = target;
    requestAnimationFrame(() => pager.current?.scrollTo({ x: target * width, animated: false }));
  }, [allAnswered, openGroups.length, width]);

  const commit = (next: Set<string>) => {
    if (!catalog) return;
    onChange(
      catalog.preferences.filter((preference) => next.has(preference.id)).map((one) => one.id),
    );
  };

  const remove = (preference: MontagePreference) => {
    const next = new Set(selected);
    next.delete(preference.id);
    commit(next);
    const open = groups.filter((group) => !answered(group.id, next));
    const index = open.findIndex((group) => group.id === preference.groupId);
    if (index !== -1) page.current = index;
  };

  const toggle = (preference: MontagePreference, group: MontagePreferenceGroup) => {
    if (!catalog) return;
    const next = new Set(selected);
    if (next.has(preference.id)) {
      next.delete(preference.id);
    } else {
      if (!group.multiple) {
        for (const other of catalog.preferences) {
          if (other.groupId === group.id) next.delete(other.id);
        }
      }
      next.add(preference.id);
    }
    commit(next);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {catalog === null ? (
        <View style={styles.centre}>
          <CircularSpinner size={28} />
        </View>
      ) : (
        <>
          {picked.length > 0 ? (
            <>
              <View style={styles.chips}>
                {picked.map((preference) => {
                  const group = groups.find((one) => one.id === preference.groupId);
                  const label = group?.about[language].name ?? preference.about[language].name;
                  return (
                    <Pressable
                      key={preference.id}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      onPress={() => remove(preference)}
                      style={styles.chip}
                    >
                      <Text role="controlSm" numberOfLines={1}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Divider hairline />
            </>
          ) : null}

          {allAnswered ? (
            <View style={styles.allChosen}>
              <Text role="row" tone="muted">
                {t('montage.order.advancedAllChosen')}
              </Text>
            </View>
          ) : (
            <View onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
              {openGroups.length === 0 ? null : width > 0 ? (
                <ScrollView
                  ref={pager}
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  style={{ height: PAGER_HEIGHT }}
                  onMomentumScrollEnd={(event) => {
                    settle(Math.round(event.nativeEvent.contentOffset.x / width));
                  }}
                >
                  {openGroups.map((group) => (
                    <GroupPage
                      key={group.id}
                      group={group}
                      options={(catalog.preferences ?? [])
                        .filter((preference) => preference.groupId === group.id)
                        .slice(0, MAX_OPTIONS)}
                      width={width}
                      language={language}
                      chosen={chosen}
                      onToggle={toggle}
                    />
                  ))}
                </ScrollView>
              ) : null}
            </View>
          )}

          {!allAnswered && openGroups.length > 0 ? (
            <Button
              label={t('montage.order.advancedSkip')}
              variant="secondary"
              onPress={() => moveTo((page.current + 1) % openGroups.length)}
            />
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}

function GroupPage({
  group,
  options,
  width,
  language,
  chosen,
  onToggle,
}: {
  group: MontagePreferenceGroup;
  options: readonly MontagePreference[];
  width: number;
  language: Language;
  chosen: ReadonlySet<string>;
  onToggle: (preference: MontagePreference, group: MontagePreferenceGroup) => void;
}) {
  const { color } = useTheme();
  const styles = useStyles();
  const cell = width > 0 ? (width - 2 * space.s3 - space.s2) / 2 : 0;
  const question = group.about[language].question || group.about[language].name;
  return (
    <View style={[styles.page, { width }]}>
      <View style={styles.questionBox}>
        <Text role="title" style={styles.question} numberOfLines={2}>
          {question}
        </Text>
      </View>
      <View style={styles.gridArea}>
        <View style={styles.grid}>
          {options.map((preference) => {
            const on = chosen.has(preference.id);
            return (
              <Pressable
                key={preference.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={preference.about[language].name}
                onPress={() => onToggle(preference, group)}
                style={[
                  styles.option,
                  { width: cell },
                  on ? { backgroundColor: color.accent, borderColor: color.accent } : null,
                ]}
              >
                <Text
                  role="controlSm"
                  numberOfLines={2}
                  style={[styles.optionWord, on ? { color: color.onFill } : null]}
                >
                  {preference.about[language].name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const useStyles = themed(({ color }) =>
  StyleSheet.create({
    centre: {
      alignItems: 'center',
      paddingVertical: space.s4,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: space.s2,
    },
    chip: {
      paddingHorizontal: space.s3,
      paddingVertical: space.s1,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: color.line,
      backgroundColor: color.raise,
      maxWidth: '100%',
    },
    page: {
      paddingHorizontal: space.s3,
      gap: space.s3,
    },
    questionBox: {
      height: OPTION_HEIGHT,
      justifyContent: 'center',
    },
    question: {
      textAlign: 'center',
    },
    gridArea: {
      height: OPTION_HEIGHT * 2 + space.s2,
      justifyContent: 'center',
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: space.s2,
    },
    option: {
      height: OPTION_HEIGHT,
      paddingHorizontal: space.s2,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: color.line,
      backgroundColor: color.raise,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionWord: {
      textAlign: 'center',
    },
    allChosen: {
      height: PAGER_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
