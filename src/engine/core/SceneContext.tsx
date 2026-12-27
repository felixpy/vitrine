import type { SceneMeta } from '@app/scene-types';
import { createContext, type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';
import type { InspectorRegistryStore } from './inspector';
import type { TelemetryStore } from './telemetry';
import type { ViewportControlStore } from './viewport-controls';

export type ControlHints = Pick<SceneMeta, 'controlsHint' | 'compactControlsHint'>;

export interface SceneRuntimeContextValue {
  readonly setControlHints?: (hints?: ControlHints) => void;
  readonly meta: SceneMeta;
  readonly telemetry: TelemetryStore;
  readonly viewportControls: ViewportControlStore;
  readonly inspectorStore: InspectorRegistryStore;
  readonly openingTaps?: number[];
}

export const SceneRuntimeContext = createContext<SceneRuntimeContextValue | null>(null);

export const SceneHudTarget = createContext<HTMLDivElement | null>(null);

/** Mount scene actions beside the shell controls, outside the captured canvas. */
export function SceneHud({ children }: { children: ReactNode }) {
  const target = useContext(SceneHudTarget);
  return target ? createPortal(children, target) : null;
}

export function useSceneRuntime(): SceneRuntimeContextValue {
  const ctx = useContext(SceneRuntimeContext);
  if (!ctx) {
    throw new Error('useSceneRuntime() must be called inside a mounted SceneShell.');
  }
  return ctx;
}
