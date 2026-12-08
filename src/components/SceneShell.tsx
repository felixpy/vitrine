import { copyTextToClipboard } from '@app/clipboard';
import { withBaseUrl } from '@app/paths';
import type { RegisteredScene } from '@app/scene-types';
import { useIsCompactViewport } from '@app/useMediaQuery';
import { InspectorRegistryStore } from '@engine/core/inspector';
import { SceneRuntimeContext } from '@engine/core/scene-context';
import { TelemetryStore } from '@engine/core/telemetry';
import { useViewportControls, ViewportControlStore } from '@engine/core/viewport-controls';
import { Button } from '@ui-sdk/react/button';
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover';
import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  Info,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { StudioInspector } from './inspector/StudioInspector';
import { SceneErrorBoundary } from './SceneErrorBoundary';
import { SceneSwitcher } from './SceneSwitcher';
import { TelemetryStrip } from './TelemetryStrip';

interface SceneShellProps {
  scene: RegisteredScene;
}

declare global {
  interface Window {
    __STAGE__?: {
      sceneId: string;
      getCanvas: () => HTMLCanvasElement | null;
      getRenderer: () => unknown;
      setHudVisible: (visible: boolean) => void;
      setControlsOpen: (open: boolean) => void;
      setPaused: (paused: boolean) => void;
      setTimeScale: (scale: number) => void;
      setManualLoop: (enabled: boolean) => void;
      stepFrame: (dtSeconds?: number) => Promise<void>;
      reset: () => void;
      call: (action: string, ...args: unknown[]) => unknown;
      actions: () => string[];
    };
  }
}

export function SceneShell({ scene }: SceneShellProps) {
  const { meta, Component } = scene;
  const navigate = useNavigate();
  const location = useLocation();

  const cleanCaptureMode = useMemo(() => {
    const query = new URLSearchParams(location.search);
    return query.get('clean') === '1' || query.get('hud') === '0';
  }, [location.search]);

  const telemetry = useMemo(() => new TelemetryStore(), []);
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hintVisible, setHintVisible] = useState(!cleanCaptureMode);
  const [promptCopied, setPromptCopied] = useState(false);
  const promptCopyTimerRef = useRef<number | null>(null);

  const handleCopyPrompt = useCallback(async () => {
    if (!meta.prompt) return;
    const ok = await copyTextToClipboard(meta.prompt);
    if (!ok) return;
    setPromptCopied(true);
    if (promptCopyTimerRef.current !== null) {
      window.clearTimeout(promptCopyTimerRef.current);
    }
    promptCopyTimerRef.current = window.setTimeout(() => {
      setPromptCopied(false);
      promptCopyTimerRef.current = null;
    }, 1800);
  }, [meta.prompt]);

  useEffect(() => {
    return () => {
      if (promptCopyTimerRef.current !== null) {
        window.clearTimeout(promptCopyTimerRef.current);
      }
    };
  }, []);

  const accentColor = meta.engine === 'three' ? '#5ca4ff' : '#f28c63';
  const engineLabel = meta.engine === 'three' ? 'Three.js' : 'PixiJS';
  const stageBackdrop = meta.backdropColor ?? '#0b0e14';

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    document.title = `${meta.title} — Vitrine`;
    return () => {
      document.title = 'Vitrine — Interactive WebGPU Works';
    };
  }, [meta.title]);

  useEffect(() => {
    const timer = window.setTimeout(() => setHintVisible(false), 4000);
    const dismiss = () => setHintVisible(false);
    window.addEventListener('pointerdown', dismiss, { once: true });
    window.addEventListener('wheel', dismiss, { once: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('wheel', dismiss);
    };
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.code === 'Space') {
        event.preventDefault();
        viewportControls.togglePaused();
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'h') {
        setHudVisible((prev) => !prev);
      } else if (key === 'c') {
        setControlsOpen((prev) => !prev);
      } else if (key === 'r') {
        viewportControls.triggerSceneReset();
      } else if (key === 'f') {
        toggleFullscreen();
      } else if (key === 'm' && viewportControls.getSoundscape()) {
        void viewportControls.toggleSoundMuted();
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toggleFullscreen, viewportControls]);

  useEffect(() => {
    window.__STAGE__ = {
      sceneId: meta.id,
      getCanvas: () => viewportControls.getCanvas(),
      getRenderer: () => viewportControls.getRenderer(),
      setHudVisible: (visible: boolean) => {
        setHudVisible(visible);
        if (!visible) setHintVisible(false);
      },
      setControlsOpen: (open: boolean) => setControlsOpen(open),
      setPaused: (paused: boolean) => viewportControls.setPaused(paused),
      setTimeScale: (scale: number) => viewportControls.setTimeScale(scale),
      setManualLoop: (enabled: boolean) => viewportControls.setManualLoop(enabled),
      stepFrame: (dtSeconds = 1 / 60) => viewportControls.stepFrame(dtSeconds),
      reset: () => viewportControls.triggerSceneReset(),
      call: (action: string, ...args: unknown[]) => {
        const fn = viewportControls.getDirectorActions()[action] as
          | ((...a: unknown[]) => unknown)
          | undefined;
        return fn ? fn(...args) : undefined;
      },
      actions: () => Object.keys(viewportControls.getDirectorActions()),
    };
    return () => {
      if (window.__STAGE__?.sceneId === meta.id) {
        delete window.__STAGE__;
      }
    };
  }, [meta.id, viewportControls]);

  const contextValue = useMemo(
    () => ({
      meta,
      telemetry,
      viewportControls,
      inspectorStore,
    }),
    [meta, telemetry, viewportControls, inspectorStore],
  );

  return (
    <SceneRuntimeContext.Provider value={contextValue}>
      <div className="scene-stage" style={{ backgroundColor: stageBackdrop }}>
        {/* Full-bleed isolated graphics canvas */}
        <SceneErrorBoundary sceneTitle={meta.title}>
          <Suspense
            fallback={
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
            }
          >
            <Component />
          </Suspense>
        </SceneErrorBoundary>

        {/* Smooth progressive WebP poster & subtle Loading XX% pill while scene assets stream in */}
        {!cleanCaptureMode && (
          <div
            aria-hidden={!isProgressiveLoading}
            className={`pointer-events-none fixed inset-0 z-15 flex items-center justify-center transition-opacity duration-500 ${
              isProgressiveLoading ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {meta.previewPoster && isProgressiveLoading && (
              <img
                src={withBaseUrl(meta.previewPoster)}
                alt=""
                className="h-full w-full scale-[1.02] object-cover opacity-55 blur-[2px]"
              />
            )}
            <div className="absolute flex flex-col items-center gap-2 rounded-full border border-white/[0.12] bg-[#0b0e14]/82 px-4 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.42)] backdrop-blur-sm">
              <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.04em] text-[#dce3ef]">
                <span
                  className="h-1.5 w-1.5 animate-pulse rounded-full"
                  style={{ backgroundColor: accentColor }}
                />
                <span>Loading {loadingPct}%</span>
              </div>
              <div className="h-[2px] w-28 overflow-hidden rounded-full bg-white/[0.12]">
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${loadingPct}%`,
                    backgroundColor: accentColor,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Minimal reveal button when entire HUD is hidden (omitted in ?clean=1 capture mode) */}
        {!hudVisible && !cleanCaptureMode && (
          <Button
            onClick={() => setHudVisible(true)}
            aria-label="Restore HUD"
            className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-30 flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#0b0e14]/78 px-3.5 text-[11.5px] font-medium text-[#d6dce8] shadow-[0_8px_28px_rgba(0,0,0,0.28)] backdrop-blur-sm transition-colors hover:border-white/25 hover:bg-[#0b0e14]/88 hover:text-white md:h-auto md:px-3 md:py-1.5 md:text-[11px]"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>HUD</span>
          </Button>
        )}

        {/* Top navigation bar: unified single-row glass bar on mobile (<768px), breadcrumb pill on desktop */}
        <header
          className={`pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 left-3 z-20 flex items-center transition-opacity duration-200 md:right-auto ${
            hudVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="pointer-events-auto flex h-11 w-full items-center justify-between gap-1 rounded-full border border-white/[0.12] bg-[#0b0e14]/76 px-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.28)] backdrop-blur-sm md:h-10 md:w-auto md:justify-start md:gap-0.5 md:bg-[#0b0e14]/74">
            <div className="flex min-w-0 flex-1 items-center gap-0.5 md:flex-initial">
              <Button
                onClick={() => void navigate('/')}
                aria-label="Back to Vitrine gallery"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[12px] font-medium text-[#c5cddb] transition-colors hover:bg-white/[0.1] hover:text-white md:h-auto md:w-auto md:px-2.5 md:py-1.5"
              >
                <ArrowLeft className="h-4 w-4 md:h-3.5 md:w-3.5" />
                <span className="hidden md:inline">Vitrine</span>
              </Button>

              <span className="select-none text-xs text-white/25">/</span>

              <SceneSwitcher
                currentMeta={meta}
                accentColor={accentColor}
                isCompact={isCompact}
                onSelectScene={(id) => void navigate(`/scenes/${id}`)}
                onGoHome={() => void navigate('/')}
              />
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {(meta.notes || meta.prompt) && (
                <Popover>
                  <PopoverTrigger
                    aria-label="Architecture notes and prompt"
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#a4aec0] transition-colors hover:bg-white/[0.1] hover:text-white data-open:bg-white/[0.12] data-open:text-white md:h-auto md:w-auto md:p-1.5"
                  >
                    <Info className="h-4 w-4 md:h-3.5 md:w-3.5" />
                  </PopoverTrigger>
                  <PopoverContent
                    side="bottom"
                    align={isCompact ? 'end' : 'start'}
                    sideOffset={8}
                    aria-label="Scene notes and prompt"
                    className="z-50 w-[min(24rem,calc(100vw-1.5rem))] rounded-xl border border-white/[0.12] bg-[#0b0e14]/86 p-4 text-xs leading-relaxed text-[#c6cfde] shadow-[0_16px_44px_rgba(0,0,0,0.45)] backdrop-blur-xl backdrop-saturate-150"
                  >
                    <p className="font-semibold text-[#eef1f6]">{meta.title}</p>
                    <p className="mt-1 text-[#b4becf]">{meta.subtitle}</p>
                    {meta.prompt && (
                      <div className="mt-3 rounded-lg border border-white/[0.09] bg-white/[0.03] p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] tracking-[0.06em] text-[#8f99ab] uppercase">
                            Implementation prompt
                          </span>
                          <Button
                            onClick={() => void handleCopyPrompt()}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                              promptCopied
                                ? 'border-[#4fd19b]/40 bg-[#4fd19b]/15 text-[#4fd19b]'
                                : 'border-white/[0.12] bg-white/[0.05] text-[#d9e0ec] hover:bg-white/[0.12] hover:text-white'
                            }`}
                          >
                            {promptCopied ? (
                              <Check className="h-2.5 w-2.5" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                            <span>{promptCopied ? 'Copied' : 'Copy prompt'}</span>
                          </Button>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-[1.55] text-[#aeb7c7]">
                          {meta.prompt}
                        </p>
                      </div>
                    )}
                    {!meta.prompt && meta.notes && (
                      <p className="mt-2.5 border-t border-white/[0.09] pt-2.5 text-[#9aa4b6]">
                        {meta.notes}
                      </p>
                    )}
                  </PopoverContent>
                </Popover>
              )}

              {/* Compact/mobile quick instrument buttons inside the unified top bar */}
              {isCompact && (
                <Toolbar
                  aria-label="Mobile scene actions"
                  className="flex shrink-0 items-center gap-0.5"
                >
                  {vpState.hasSoundscape && (
                    <ToolbarButton
                      onClick={() => void viewportControls.toggleSoundMuted()}
                      aria-label={vpState.soundMuted ? 'Unmute soundscape' : 'Mute soundscape'}
                      aria-pressed={!vpState.soundMuted}
                      className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors ${
                        vpState.soundMuted
                          ? 'text-[#a4aec0] hover:bg-white/[0.1] hover:text-white'
                          : 'text-white'
                      }`}
                      style={
                        !vpState.soundMuted
                          ? {
                              backgroundColor: `${accentColor}26`,
                              color: accentColor,
                            }
                          : undefined
                      }
                    >
                      {vpState.soundMuted ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </ToolbarButton>
                  )}

                  <ToolbarButton
                    onClick={() => setControlsOpen((prev) => !prev)}
                    aria-label={controlsOpen ? 'Close controls drawer' : 'Open controls drawer'}
                    aria-expanded={controlsOpen}
                    className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors ${
                      controlsOpen
                        ? 'text-white'
                        : 'text-[#cfd6e3] hover:bg-white/[0.1] hover:text-white'
                    }`}
                    style={
                      controlsOpen
                        ? {
                            backgroundColor: `${accentColor}2b`,
                            color: accentColor,
                          }
                        : undefined
                    }
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </ToolbarButton>
                </Toolbar>
              )}
            </div>
          </div>
        </header>

        {/* Studio Inspector: top-right morphing card on desktop, @ui-sdk/react Drawer sheet on mobile */}
        <StudioInspector
          open={controlsOpen}
          hudVisible={hudVisible}
          isFullscreen={isFullscreen}
          onToggleOpen={() => setControlsOpen((prev) => !prev)}
          onHideHud={() => setHudVisible(false)}
          onToggleFullscreen={toggleFullscreen}
        />

        {/* Bottom-left: Self-contained translucent glass telemetry bar */}
        <div
          className={`pointer-events-none fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-20 transition-opacity duration-200 ${
            hudVisible && !(isCompact && controlsOpen) ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <TelemetryStrip store={telemetry} accentColor={accentColor} />
        </div>

        {/* Ephemeral bottom-right interaction whisper — adapts copy for touch vs desktop */}
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed right-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 max-w-[56vw] truncate rounded-full border border-white/[0.1] bg-[#0b0e14]/74 px-3 py-1.5 font-mono text-[10px] tracking-wide text-[#c8d0de] shadow-[0_8px_24px_rgba(0,0,0,0.24)] backdrop-blur-sm transition-opacity duration-700 md:max-w-[52vw] md:text-[10.5px] ${
            hintVisible && hudVisible && !(isCompact && controlsOpen) ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {isCompact
            ? '1 finger orbit · Pinch zoom'
            : (meta.controlsHint ?? 'Drag to orbit · Scroll to zoom')}
        </div>
      </div>
    </SceneRuntimeContext.Provider>
  );
}
