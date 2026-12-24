import { useCallback, useEffect, useRef, useState } from 'react';
import { useSharedValue, withTiming } from 'react-native-reanimated';

const SCROLL_THRESHOLD = 16;
const SCROLL_DIRECTION_STEP = 0.5;

export function useGalleryChrome({
  selectionDefault = false,
  canSelect = true,
  selecting: forcedSelecting,
  onSelectingChange,
  revealActions = false,
}: {
  selectionDefault?: boolean;
  canSelect?: boolean;
  selecting?: boolean;
  onSelectingChange?: (next: boolean) => void;
  /** Держать боковые кнопки открытыми, даже когда листать нечего. */
  revealActions?: boolean;
}) {
  const chrome = useSharedValue(0);
  const selectionChrome = useSharedValue(0);
  const filterAnim = useSharedValue(0);
  const [scrolled, setScrolled] = useState(false);
  const [actionsShown, setActionsShown] = useState(false);
  const lastOffset = useRef(0);
  const [ownSelecting, setOwnSelecting] = useState(selectionDefault);
  const selecting = forcedSelecting ?? ownSelecting;
  const [filtering, setFiltering] = useState(false);

  const setSelecting = useCallback(
    (next: boolean) => {
      if (forcedSelecting === undefined) setOwnSelecting(next);
      onSelectingChange?.(next);
    },
    [forcedSelecting, onSelectingChange],
  );

  // Скрытие в просмотрщике не должно сбрасывать состояние: худ возвращается уже тем,
  // каким он должен быть сейчас, без мелькания основной кнопки.
  const actionsOpen = scrolled || filtering || revealActions;
  const selectionOpen = actionsShown || filtering || revealActions;

  useEffect(() => {
    chrome.value = withTiming(actionsOpen ? 1 : 0, { duration: 200 });
  }, [actionsOpen, chrome]);

  useEffect(() => {
    selectionChrome.value = withTiming(selectionOpen ? 1 : 0, { duration: 200 });
  }, [selectionChrome, selectionOpen]);

  useEffect(() => {
    if (selecting) setActionsShown(true);
  }, [selecting]);

  useEffect(() => {
    filterAnim.value = withTiming(filtering ? 1 : 0, { duration: 240 });
  }, [filterAnim, filtering]);

  // offset — насколько список отведён от нижнего края: 0 у конца, растёт при прокрутке вверх.
  const onScroll = useCallback((offset: number) => {
    const current = Math.max(0, offset);
    setScrolled(current > SCROLL_THRESHOLD);
    if (current - lastOffset.current > SCROLL_DIRECTION_STEP) {
      lastOffset.current = current;
      setActionsShown(false);
    } else if (lastOffset.current - current > SCROLL_DIRECTION_STEP) {
      lastOffset.current = current;
      setActionsShown(true);
    }
  }, []);

  const toggleSelecting = useCallback(() => {
    if (!canSelect) return;
    setSelecting(!selecting);
  }, [canSelect, selecting, setSelecting]);

  const closeFilter = useCallback(() => setFiltering(false), []);

  return {
    chrome,
    selectionChrome,
    filterAnim,
    scrolled,
    selecting,
    setSelecting,
    toggleSelecting,
    filtering,
    setFiltering,
    closeFilter,
    onScroll,
    actionsOpen,
    selectionOpen,
  };
}
