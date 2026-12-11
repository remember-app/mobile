import { useState } from 'react';
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { height, radius, space, themed, useTheme } from '@/ui/theme';
import { hitSlop, TAP, useFocusRing, useHoverFocus } from '../internal/interaction';
import { Icon, type IconComponent } from '../primitives/icon';
import { Text } from '../primitives/text';

type SegmentOption<T extends string | number> = {
  value: T;
  label: string;
  icon?: IconComponent;
  disabled?: boolean;
};
type SegmentProps<T extends string | number> = {
  label: string;
  hideLabel?: boolean;
  small?: boolean;
  onSurface?: boolean;
  options: readonly SegmentOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
};
const STACKED = 22;
function rowHolds(width: number, words: readonly number[]): boolean {
  const cell = (width - 2 * (space.s1 + 1) - space.s1 * (words.length - 1)) / words.length;
  return words.every((word) => word <= cell - 2 * space.s1);
}
export function Segment<T extends string | number>({
  label,
  hideLabel,
  small,
  onSurface,
  options,
  value,
  onChange,
  onClear,
  style,
}: SegmentProps<T>) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const [words, setWords] = useState<readonly number[]>([]);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }],
  }));
  const block = () => {
    shake.value = withSequence(
      withTiming(-6, { duration: 45 }),
      withTiming(6, { duration: 45 }),
      withTiming(-4, { duration: 45 }),
      withTiming(0, { duration: 45 }),
    );
  };
  const drawn = options.map((_, at) => words[at]);
  const measured = width > 0 && drawn.every((word) => word !== undefined);
  const stacked = measured && !rowHolds(width, drawn);
  return (
    <View
      style={[styles.group, style]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {hideLabel ? null : (
        <Text role="eyebrow" tone="muted" accessibilityRole="header">
          {label.toUpperCase()}
        </Text>
      )}
      <Animated.View
        style={[
          styles.segment,
          onSurface ? styles.onSurface : null,
          stacked ? styles.stacked : null,
          measured ? null : styles.unseen,
          shakeStyle,
        ]}
        accessibilityRole={onClear ? undefined : 'radiogroup'}
        accessibilityLabel={label}
      >
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Option
              key={option.value}
              label={option.label}
              icon={option.icon}
              small={small}
              stacked={stacked}
              checked={checked}
              disabled={option.disabled === true}
              switchable={!!onClear}
              onBlocked={block}
              onPress={checked && onClear ? onClear : () => onChange(option.value)}
            />
          );
        })}
      </Animated.View>

      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.measure}
      >
        {options.map((option, at) => (
          <Text
            key={option.value}
            role="controlSm"
            style={small ? styles.small : null}
            onLayout={(event) => {
              const word = event.nativeEvent.layout.width + (option.icon ? 22 : 0);
              setWords((had) => (had[at] === word ? had : Object.assign([...had], { [at]: word })));
            }}
          >
            {option.label}
          </Text>
        ))}
      </View>
    </View>
  );
}
function Option({
  label,
  icon,
  small,
  stacked,
  checked,
  disabled,
  switchable,
  onBlocked,
  onPress,
}: {
  label: string;
  icon?: IconComponent;
  small?: boolean;
  stacked: boolean;
  checked: boolean;
  disabled: boolean;
  switchable: boolean;
  onBlocked: () => void;
  onPress: () => void;
}) {
  const { hovered, focused, props } = useHoverFocus();
  const { color } = useTheme();
  const styles = useStyles();
  const focusRing = useFocusRing();
  const tall = stacked ? TAP : height.segment;
  const tint = disabled ? color.faint : checked ? color.ink : hovered ? color.paper : color.muted;
  return (
    <Pressable
      accessibilityRole={switchable ? 'togglebutton' : 'radio'}
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      hitSlop={hitSlop(TAP, tall)}
      onPress={disabled ? onBlocked : onPress}
      {...props}
      style={[
        styles.option,
        { minHeight: tall },
        stacked ? styles.optionStacked : styles.optionRow,
        checked ? styles.checked : null,
        disabled ? styles.disabled : null,
        focused && !disabled ? focusRing : null,
      ]}
    >
      <View style={[styles.face, stacked ? styles.faceStacked : null]}>
        {icon ? <Icon icon={icon} size={small ? 14 : 16} color={tint} /> : null}
        <Text
          role="controlSm"
          style={[
            small ? styles.small : null,
            stacked ? (small ? styles.linesSmall : styles.lines) : null,
            { color: tint },
          ]}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
const useStyles = themed(({ color }) =>
  StyleSheet.create({
    group: { gap: space.s2 },
    segment: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s1,
      padding: space.s1,
      backgroundColor: color.surface,
      borderWidth: 1,
      borderColor: color.line,
      borderRadius: radius.pill,
    },
    onSurface: { backgroundColor: color.ink },
    stacked: {
      flexDirection: 'column',
      alignItems: 'stretch',
      borderRadius: STACKED,
    },
    unseen: { opacity: 0 },
    measure: { position: 'absolute', top: 0, left: 0, alignItems: 'flex-start', opacity: 0 },
    option: {
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
    },
    face: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s1,
    },
    faceStacked: {
      flexDirection: 'column',
    },
    optionRow: { flexGrow: 1, flexBasis: 0, paddingHorizontal: space.s1 },
    optionStacked: {
      paddingVertical: space.s2,
      paddingHorizontal: space.s3,
      borderRadius: STACKED - space.s1,
    },
    checked: { backgroundColor: color.paper },
    disabled: { opacity: 0.35 },
    small: { fontSize: 13 },
    lines: { lineHeight: 18, textAlign: 'center' },
    linesSmall: { lineHeight: 17, textAlign: 'center' },
  }),
);
