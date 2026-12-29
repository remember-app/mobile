import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { type ComponentRef, type Ref, useCallback, useContext, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from 'react-native';
import { font, height, radius, space, themed, type, useTheme } from '@/ui/theme';
import { SheetInput } from '../internal/interaction';
import { Text, TYPE_MOST } from '../primitives/text';

export type FieldState = 'ok' | 'error';
export type TextInputRef = ComponentRef<typeof TextInput>;

const FACE = { ...type.subtitle, fontFamily: font.medium };
const NOTE_LINES = 8;

export function noteHeight(fontScale: number): number {
  return Math.ceil(FACE.lineHeight * NOTE_LINES * Math.min(fontScale, TYPE_MOST)) + space.s2 * 2;
}

function useFieldRef(forwarded?: Ref<TextInputRef>) {
  const own = useRef<TextInputRef>(null);
  const set = useCallback(
    (node: TextInputRef | null) => {
      own.current = node;
      if (typeof forwarded === 'function') forwarded(node);
      else if (forwarded) (forwarded as { current: TextInputRef | null }).current = node;
    },
    [forwarded],
  );
  return [own, set] as const;
}

export function Field({
  label,
  prefix,
  style,
  onFocus,
  onBlur,
  inputRef,
  ...input
}: TextInputProps & {
  label: string;
  prefix?: string;
  inputRef?: Ref<TextInputRef>;
}) {
  const [focused, setFocused] = useState(false);
  const theme = useTheme();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const sheet = useContext(SheetInput);
  const Input = sheet ? (BottomSheetTextInput as unknown as typeof TextInput) : TextInput;
  const [own, setRef] = useFieldRef(inputRef);
  const disabled = input.editable === false;
  return (
    <View style={styles.field}>
      <View
        style={[
          styles.box,
          {
            borderColor: focused ? theme.color.accent : theme.color.line,
            backgroundColor: disabled ? theme.color.raise : theme.color.surface,
          },
        ]}
      >
        {prefix ? (
          <Text tone="faint" style={FACE}>
            {prefix}
          </Text>
        ) : null}
        <Input
          ref={setRef}
          accessibilityLabel={label}
          placeholderTextColor={theme.color.faint}
          maxFontSizeMultiplier={TYPE_MOST}
          {...input}
          pointerEvents={focused || disabled ? 'auto' : 'none'}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            FACE,
            input.multiline ? styles.note : null,
            input.multiline ? { maxHeight: noteHeight(fontScale) } : null,
            { color: disabled ? theme.color.faint : theme.color.paper },
            style,
          ]}
        />
        {!focused && !disabled ? (
          <Pressable
            accessible={false}
            onPress={() => own.current?.focus()}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>
    </View>
  );
}

export function CodeField({
  label,
  value,
  onChangeText,
  length = 6,
  state,
  autoFocus,
  alnum,
  onFocus,
  inputRef,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  length?: number;
  state?: FieldState;
  autoFocus?: boolean;
  alnum?: boolean;
  onFocus?: () => void;
  inputRef?: Ref<TextInputRef>;
}) {
  const [focused, setFocused] = useState(false);
  const theme = useTheme();
  const styles = useStyles();
  const [own, setRef] = useFieldRef(inputRef);
  return (
    <View style={styles.field}>
      <View style={styles.code}>
        {Array.from({ length }, (_, i) => (
          <View
            key={i}
            style={[
              styles.cell,
              {
                borderColor:
                  state === 'error'
                    ? theme.color.dangerText
                    : state === 'ok'
                      ? theme.color.accent
                      : focused && i === Math.min(value.length, length - 1)
                        ? theme.color.accent
                        : theme.color.line,
              },
            ]}
          >
            <Text style={styles.cellDigit}>{value[i] ?? ''}</Text>
          </View>
        ))}
        <TextInput
          ref={setRef}
          accessibilityLabel={label}
          value={value}
          onChangeText={(next) =>
            onChangeText(
              (alnum
                ? next.toUpperCase().replace(/[^0-9A-Z]/g, '')
                : next.replace(/\D/g, '')
              ).slice(0, length),
            )
          }
          keyboardType={alnum ? 'default' : 'number-pad'}
          maxLength={length}
          {...(alnum
            ? { autoCapitalize: 'none' as const, autoCorrect: false }
            : { textContentType: 'oneTimeCode' as const, autoComplete: 'one-time-code' as const })}
          maxFontSizeMultiplier={TYPE_MOST}
          autoFocus={autoFocus}
          pointerEvents={focused ? 'auto' : 'none'}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => setFocused(false)}
          caretHidden
          selectionColor="transparent"
          style={[StyleSheet.absoluteFill, styles.codeInput]}
        />
        {!focused ? (
          <Pressable
            accessible={false}
            onPress={() => own.current?.focus()}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>
    </View>
  );
}

const AREA_LINE = 24;
const AREA_EDGE = 1 + space.s4;

export function areaSight(fontScale: number): number {
  return AREA_EDGE * 2 + 3 * AREA_LINE * Math.min(fontScale, TYPE_MOST);
}

const useStyles = themed(({ color }) =>
  StyleSheet.create({
    field: { alignSelf: 'stretch', gap: space.s3 },
    box: {
      minHeight: height.fieldTall,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s1,
      paddingHorizontal: 18,
      borderRadius: radius.section,
      borderWidth: 1,
    },
    input: { flex: 1, minWidth: 0, paddingVertical: space.s2 },
    note: { textAlignVertical: 'top' },
    code: { flexDirection: 'row', gap: space.s2 },
    cell: {
      flex: 1,
      minHeight: height.code,
      borderRadius: radius.cell,
      borderWidth: 1,
      backgroundColor: color.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cellDigit: {
      fontFamily: type.title.fontFamily,
      fontSize: 22,
      lineHeight: 28,
      color: color.paper,
    },
    codeInput: { color: 'transparent' },
  }),
);
