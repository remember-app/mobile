import { type ReactElement, type ReactNode, useCallback, useEffect, useState } from 'react';
import type { ScrollViewInstance } from 'react-native';
import {
  type AnimatedRef,
  type SharedValue,
  scrollTo,
  useAnimatedReaction,
} from 'react-native-reanimated';

import { STRIP_PITCH } from './layout';

function PagePositionBridge({
  position,
  onPosition,
  children,
}: {
  position: SharedValue<number>;
  onPosition: (position: SharedValue<number>) => void;
  children: ReactNode;
}) {
  useEffect(() => {
    onPosition(position);
  }, [onPosition, position]);
  return <>{children}</>;
}

/**
 * Лента едет за пальцем вместе со страницей: библиотека отдаёт дробный номер
 * текущей страницы в renderContainer, по нему двигаем полосу.
 */
export function usePagerStrip({
  opening,
  stripRef,
  stripX,
  stripActive,
  ready = true,
}: {
  opening: number;
  stripRef: AnimatedRef<ScrollViewInstance>;
  stripX: SharedValue<number>;
  stripActive: SharedValue<number>;
  ready?: boolean;
}) {
  const [pagePosition, setPagePosition] = useState<SharedValue<number> | null>(null);

  useAnimatedReaction(
    () => (pagePosition ? pagePosition.value : opening),
    (page) => {
      if (!pagePosition || !ready || stripActive.value !== 0) return;
      const x = page * STRIP_PITCH;
      stripX.value = x;
      scrollTo(stripRef, x, 0, false);
    },
    [opening, pagePosition, ready, stripActive, stripRef, stripX],
  );

  return useCallback(
    (
      children: ReactElement,
      helpers: { dismiss: () => void; pagePosition: SharedValue<number> },
    ) => (
      <PagePositionBridge position={helpers.pagePosition} onPosition={setPagePosition}>
        {children}
      </PagePositionBridge>
    ),
    [],
  );
}
