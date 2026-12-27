import { SceneModuleError } from '@app/scene-module-error';
import { openingPoster } from '@app/scene-poster';
import type { RegisteredScene } from '@app/scene-types';
import { useIsCompactViewport } from '@app/use-media-query';
import { InspectorRegistryStore } from '@engine/core/inspector';
import { type ControlHints, SceneHudTarget, SceneRuntimeContext } from '@engine/core/SceneContext';
import { TelemetryStore } from '@engine/core/telemetry';
import { useViewportControls, ViewportControlStore } from '@engine/core/viewport-controls';
import {
  type ComponentType,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { StudioInspector } from './inspector/StudioInspector';
import { SceneErrorBoundary } from './SceneErrorBoundary';
import { SceneOverlays } from './shell/SceneOverlays';
import { SceneTopBar } from './shell/SceneTopBar';
import { useStageBridge } from './shell/use-stage-bridge';

interface SceneShellProps {
  scene: RegisteredScene;
}

function SceneContent({ scene, fallback }: SceneShellProps & { fallback: ReactNode }) {
  const [component, setComponent] = useState<ComponentType | SceneModuleError>();
  // Mount as soon as the chunk resolves, without Suspense's minimum fallback duration.
  useEffect(() => {
    let active = true;
    void scene.load().then(
      (mod) => {
        if (active) setComponent(() => mod.default);
      },
      (error) => {
        if (active) setComponent(new SceneModuleError(error));
      },
    );
    return () => {
      active = false;
    };
  }, [scene]);
  if (component instanceof SceneModuleError) throw component;
  const Component = component;
  return Component ? <Component /> : fallback;
}

function OpeningPoster({
  scene,
  telemetry,
  taps,
}: SceneShellProps & { telemetry: TelemetryStore; taps: number[] }) {
  const ready = useSyncExternalStore(
    telemetry.subscribe,
    () => telemetry.getSnapshot().drawCalls !== null,
  );
  const press = useRef<PointerEvent | null>(null);
  const [hidden, setHidden] = useState(false);
  const poster = openingPoster(scene.meta, import.meta.env.BASE_URL);
  if (!poster || hidden) return null;
  return (
    <picture>
      <source media={poster.media} srcSet={poster.tall} />
      <img
        data-scene-poster=""
        data-ready={ready}
        src={poster.wide}
        alt=""
        draggable={false}
        fetchPriority="high"
        onPointerDown={(event) => {
          press.current = event.button === 0 && event.isPrimary ? event.nativeEvent : null;
        }}
        onPointerUp={(event) => {
          const start = press.current;
          press.current = null;
          if (!start || ready || event.pointerId !== start.pointerId || taps.length >= 8) return;
          if (
            event.timeStamp - start.timeStamp < 400 &&
            Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 7
          )
            taps.push(event.timeStamp);
        }}
        onTransitionEnd={() => setHidden(true)}
      />
    </picture>
  );
}

export function SceneShell({ scene }: SceneShellProps) {
  const { meta } = scene;
  const navigate = useNavigate();
  const location = useLocation();

  const cleanCaptureMode = useMemo(() => {
    const query = new URLSearchParams(location.search);
    return query.get('clean') === '1' || query.get('hud') === '0';
  }, [location.search]);

  const telemetry = useMemo(() => new TelemetryStore(), []);
  const [openingTaps] = useState(() => {
    const initial = document.querySelector<HTMLImageElement & { openingTaps?: number[] }>(
      '#root > picture > [data-scene-poster]',
    );
    return initial?.openingTaps ?? [];
  });
  const viewportControls = useMemo(() => new ViewportControlStore(), []);
  const inspectorStore = useMemo(() => new InspectorRegistryStore(), []);
  const vpState = useViewportControls(viewportControls);
  const isProgressiveLoading = vpState.loadingProgress !== null && vpState.loadingProgress < 1;
  const loadingPct = Math.round((vpState.loadingProgress ?? 0) * 100);

  const isCompact = useIsCompactViewport();
  const [controlsOpen, setControlsOpen] = useState(
    cleanCaptureMode ? false : (meta.inspectorDefaultOpen ?? false),
  );
  const [hudVisible, setHudVisible] = useState(!cleanCaptureMode);
  const [controlHints, setControlHints] = useState<ControlHints>();
  const [hintVisible, setHintVisible] = useState(!cleanCaptureMode);
  const [hudTarget, setHudTarget] = useState<HTMLDivElement | null>(null);

  const { isFullscreen, toggleFullscreen } = useStageBridge({
    meta,
    viewportControls,
    setHudVisible,
    setControlsOpen,
    setHintVisible,
  });

  const accentColor = meta.engine === 'three' ? '#5ca4ff' : '#f28c63';
  const engineLabel = meta.engine === 'three' ? 'Three.js' : 'PixiJS';
  const stageBackdrop = meta.backdropColor ?? '#0b0e14';
  const poster = !cleanCaptureMode && meta.openingPoster;
  const fallback = poster ? null : (
    <div
      className="flex h-full w-full items-center justify-center"
      style={{ backgroundColor: stageBackdrop }}
    >
      <div className="flex items-center gap-2.5 text-xs text-[#8f98a8]">
        <span
          className="h-1.5 w-1.5 animate-pulse rounded-full"
          style={{ backgroundColor: accentColor }}
        />
        <span>Initializing {engineLabel} WebGPU viewport...</span>
      </div>
    </div>
  );

  const contextValue = useMemo(
    () => ({
      meta,
      telemetry,
      viewportControls,
      inspectorStore,
      setControlHints,
      openingTaps,
    }),
    [meta, telemetry, viewportControls, inspectorStore, openingTaps],
  );

  return (
    <SceneRuntimeContext.Provider value={contextValue}>
      <div className="scene-stage" style={{ backgroundColor: stageBackdrop }}>
        <SceneErrorBoundary sceneTitle={meta.title}>
          {poster && <OpeningPoster scene={scene} telemetry={telemetry} taps={openingTaps} />}
          <Suspense fallback={fallback}>
            <SceneHudTarget.Provider value={hudTarget}>
              <SceneContent scene={scene} fallback={fallback} />
            </SceneHudTarget.Provider>
          </Suspense>
        </SceneErrorBoundary>

        <div className="pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 left-3 z-20 flex items-start gap-3">
          <SceneTopBar
            meta={meta}
            accentColor={accentColor}
            hudVisible={hudVisible}
            isCompact={isCompact}
            controlsOpen={controlsOpen}
            vpState={vpState}
            viewportControls={viewportControls}
            onSelectScene={(id) => void navigate(`/scenes/${id}`)}
            onGoHome={() => void navigate('/')}
            onToggleControls={() => setControlsOpen((prev) => !prev)}
            onHudMount={!cleanCaptureMode && !isProgressiveLoading ? setHudTarget : null}
          />

          <StudioInspector
            open={controlsOpen}
            hudVisible={hudVisible}
            isFullscreen={isFullscreen}
            onToggleOpen={() => setControlsOpen((prev) => !prev)}
            onHideHud={() => setHudVisible(false)}
            onToggleFullscreen={toggleFullscreen}
          />
        </div>

        <SceneOverlays
          meta={controlHints ? { ...meta, ...controlHints } : meta}
          accentColor={accentColor}
          telemetry={telemetry}
          cleanCaptureMode={cleanCaptureMode}
          isProgressiveLoading={isProgressiveLoading}
          loadingPct={loadingPct}
          hudVisible={hudVisible}
          hintVisible={hintVisible}
          isCompact={isCompact}
          controlsOpen={controlsOpen}
          onRestoreHud={() => setHudVisible(true)}
        />
      </div>
    </SceneRuntimeContext.Provider>
  );
}
