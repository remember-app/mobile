import {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetView,
} from '@gorhom/bottom-sheet';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { KeyboardController } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, space, useTheme } from '@/ui/theme';
import { SheetInput } from '../internal/interaction';

type Props = {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function BottomSheet({ visible, onClose, children }: Props) {
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  const sheet = useRef<BottomSheetModal>(null);
  const shown = useRef(false);

  useEffect(() => {
    if (visible) {
      if (shown.current) return;
      shown.current = true;
      sheet.current?.present();
      return;
    }
    if (!shown.current) return;
    shown.current = false;
    void KeyboardController.dismiss();
    sheet.current?.dismiss();
  }, [visible]);

  const dismissed = useCallback(() => {
    if (!shown.current) return;
    shown.current = false;
    onClose();
  }, [onClose]);

  const backdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.55}
        pressBehavior="close"
      />
    ),
    [],
  );

  return (
    <BottomSheetModal
      ref={sheet}
      enableDynamicSizing
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      onDismiss={dismissed}
      backdropComponent={backdrop}
      backgroundStyle={[styles.sheet, { backgroundColor: color.surface }]}
      handleStyle={styles.handle}
      handleIndicatorStyle={[styles.grabber, { backgroundColor: color.lineStrong }]}
    >
      <SheetInput.Provider value>
        <BottomSheetView style={[styles.content, { paddingBottom: insets.bottom + space.s3 }]}>
          {children}
        </BottomSheetView>
      </SheetInput.Provider>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  handle: {
    alignItems: 'center',
    paddingTop: space.s2,
    paddingBottom: space.s2,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: radius.pill,
  },
  content: {
    paddingHorizontal: space.s5,
    gap: space.s3,
  },
});
