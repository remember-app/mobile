import { createContext, useContext } from 'react';

export type ViewerScene = {
  details: Record<string, string>;
  originals: Record<string, string>;
  hdIndex: number;
  qualityOn: boolean;
  videoActive: boolean;
  muted: boolean;
  speedMode: boolean;
  zoomed: boolean;
};

export const ViewerSceneContext = createContext<ViewerScene | null>(null);

export function useViewerScene(): ViewerScene | null {
  return useContext(ViewerSceneContext);
}
