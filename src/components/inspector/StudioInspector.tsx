import { useIsCompactViewport } from '@app/useMediaQuery';
import {
  type InspectorControlSpec,
  type RegisteredInspector,
  useInspectorState,
  type Vec2Value,
} from '@engine/core/inspector';
import { useSceneRuntime } from '@engine/core/scene-context';
import { type DprMode, useViewportControls } from '@engine/core/viewport-controls';
import { Button } from '@ui-sdk/react/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible';
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerHandle,
  DrawerTitle,
} from '@ui-sdk/react/drawer';
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover';
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from '@ui-sdk/react/scroll-area';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { Separator } from '@ui-sdk/react/separator';
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs';
import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle';
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@ui-sdk/react/toolbar';
import {
  Camera,
  ChevronDown,
  EyeOff,
  Keyboard,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  PrecisionAction,
  PrecisionColor,
  PrecisionSegmented,
  PrecisionSlider,
  PrecisionToggle,
  PrecisionVec2Pad,
} from './ControlWidgets';
import { TelemetrySparkline } from './TelemetrySparkline';

interface StudioInspectorProps {
  open: boolean;
  hudVisible: boolean;
  isFullscreen: boolean;
  onToggleOpen: () => void;
  onHideHud: () => void;
  onToggleFullscreen: () => void;
}

const TIME_SCALES = [
  { value: '0.25', label: '0.25×' },
  { value: '0.5', label: '0.5×' },
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
] as const;

const DPR_MODES: readonly { value: DprMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: '1', label: '1×' },
  { value: '1.5', label: '1.5×' },
  { value: '2', label: '2×' },
];

/**
 * Single continuous morphing Studio Inspector anchored permanently to top-3 right-3.
 *
 * Stageshow craft principles:
 * - One identity: collapsing smoothly folds the sheet into its own 40px header bar in place.
 *   The fold chevron stays at the EXACT same (x, y) pixel coordinate open or closed.
 * - Zero layout shift: Reset slots always occupy fixed footprints and fade smoothly in place.
 * - Zero noisy hover tooltips: self-evident icons + click-only Shortcuts popover.
 */
export function StudioInspector({
  open,
  hudVisible,
  isFullscreen,
  onToggleOpen,
  onHideHud,
  onToggleFullscreen,
}: StudioInspectorProps) {
  const { meta, telemetry, viewportControls, inspectorStore } = useSceneRuntime();
  const { inspector } = useInspectorState(inspectorStore);
  const vpState = useViewportControls(viewportControls);

  const isCompact = useIsCompactViewport();
  const [activeTab, setActiveTab] = useState<string>('scene');
  const [capturing, setCapturing] = useState(false);

  const accentColor = meta.engine === 'three' ? '#5ca4ff' : '#f28c63';

  const customTabs = inspector?.extensions.filter((ext) => ext.placement === 'tab') ?? [];
  const customSections = inspector?.extensions.filter((ext) => ext.placement === 'section') ?? [];
  const hasSceneTab = Boolean(
    vpState.layerToggles.length > 0 ||
    (inspector && (inspector.sections.length > 0 || customSections.length > 0)),
  );

  const resolvedTab =
    activeTab === 'scene' && !hasSceneTab
      ? 'viewport'
      : activeTab !== 'scene' &&
          activeTab !== 'viewport' &&
          !customTabs.some((t) => t.id === activeTab)
        ? hasSceneTab
          ? 'scene'
          : 'viewport'
        : activeTab;

  const isModified = Boolean(inspector?.isAnyModified());

  const handleCapture = async () => {
    setCapturing(true);
    await viewportControls.captureSnapshot(meta.id);
    setCapturing(false);
  };

  const inspectorTabsBody = (
    <Tabs
      value={resolvedTab}
      onValueChange={(next) => {
        if (next) setActiveTab(next);
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <TabsList
        aria-label="Inspector sections"
        className="flex shrink-0 items-center gap-1 border-y border-white/[0.07] px-4 md:px-3.5"
      >
        {hasSceneTab && (
          <TabsTab
            value="scene"
            className="cursor-pointer px-2.5 py-2.5 text-[12px] font-medium text-[#7e8798] transition-colors hover:text-[#cfd6e3] data-selected:text-white md:px-2 md:py-2 md:text-[11.5px]"
          >
            Scene
          </TabsTab>
        )}
        <TabsTab
          value="viewport"
          className="cursor-pointer px-2.5 py-2.5 text-[12px] font-medium text-[#7e8798] transition-colors hover:text-[#cfd6e3] data-selected:text-white md:px-2 md:py-2 md:text-[11.5px]"
        >
          Viewport
        </TabsTab>
        {customTabs.map((tab) => (
          <TabsTab
            key={tab.id}
            value={tab.id}
            className="cursor-pointer truncate px-2.5 py-2.5 text-[12px] font-medium text-[#7e8798] transition-colors hover:text-[#cfd6e3] data-selected:text-white md:px-2 md:py-2 md:text-[11.5px]"
          >
            {tab.title}
          </TabsTab>
        ))}
        <TabsIndicator style={{ backgroundColor: accentColor }} />
      </TabsList>

      <ScrollArea className="relative min-h-0 flex-1">
        <ScrollAreaViewport
          className={
            isCompact
              ? 'h-full max-h-[calc(82dvh-7.5rem)] w-full'
              : 'max-h-[calc(100dvh-9.25rem)] w-full'
          }
        >
          <ScrollAreaContent className="px-4 py-2.5 md:px-3.5 md:py-2">
            {hasSceneTab && (
              <TabsPanel value="scene" className="divide-y divide-white/[0.06] outline-none">
                {/* Compact Layer Visibility Pills inside the folded-by-default Inspector */}
                {vpState.layerToggles.length > 0 && (
                  <div className="py-2.5">
                    <div className="mb-2 text-[11px] font-medium text-[#6f7889]">Layers</div>
                    <fieldset
                      aria-label="Scene layer visibility"
                      className="m-0 flex flex-wrap gap-2 border-0 p-0 md:gap-1.5"
                    >
                      {vpState.layerToggles.map((layer) => (
                        <Button
                          key={layer.id}
                          onClick={() => viewportControls.toggleLayer(layer.id)}
                          aria-pressed={layer.visible}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all duration-150 md:px-2.5 md:py-1 md:text-[11px] ${
                            layer.visible
                              ? 'text-white'
                              : 'border-white/[0.07] bg-white/[0.025] text-[#838d9f] hover:border-white/[0.15] hover:text-[#cfd6e3]'
                          }`}
                          style={
                            layer.visible
                              ? {
                                  borderColor: `${accentColor}77`,
                                  backgroundColor: `${accentColor}1e`,
                                }
                              : undefined
                          }
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full transition-colors"
                            style={{
                              backgroundColor: layer.visible
                                ? accentColor
                                : 'rgba(255,255,255,0.22)',
                            }}
                          />
                          <span>{layer.label}</span>
                        </Button>
                      ))}
                    </fieldset>
                  </div>
                )}

                {/* On mobile, surface custom extensions like Camera Shots near thumb reach right after Layers */}
                {isCompact &&
                  customSections.map((ext) => (
                    <FlatCollapsibleSection
                      key={ext.id}
                      title={ext.title}
                      defaultOpen={ext.defaultOpen ?? true}
                      modified={false}
                    >
                      {ext.render()}
                    </FlatCollapsibleSection>
                  ))}

                {/* Balanced 2-column Preset Grid */}
                {inspector && inspector.presets.length > 0 && (
                  <div className="py-2.5">
                    <div className="mb-2 text-[11px] font-medium text-[#6f7889]">Presets</div>
                    <ToggleGroup
                      value={(() => {
                        const id = inspector.activePresetId();
                        return id ? [id] : [];
                      })()}
                      onValueChange={(nextIds) => {
                        const nextId = nextIds[0];
                        const target = inspector.presets.find((p) => p.id === nextId);
                        if (target) inspector.applyPreset(target);
                      }}
                      aria-label="Scene presets"
                      className="grid grid-cols-2 gap-2 md:gap-1.5"
                    >
                      {inspector.presets.map((preset) => {
                        const active = inspector.activePresetId() === preset.id;
                        return (
                          <Toggle
                            key={preset.id}
                            value={preset.id}
                            className="cursor-pointer truncate rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-left text-[12px] font-medium text-[#9aa4b4] transition-all duration-150 hover:border-white/[0.15] hover:text-[#eef1f6] data-pressed:text-white md:px-2.5 md:py-1.5 md:text-[11px]"
                            style={
                              active
                                ? {
                                    borderColor: `${accentColor}77`,
                                    backgroundColor: `${accentColor}1e`,
                                  }
                                : undefined
                            }
                          >
                            {preset.label}
                          </Toggle>
                        );
                      })}
                    </ToggleGroup>
                  </div>
                )}

                {inspector?.sections.map((section) => (
                  <FlatCollapsibleSection
                    key={section.id}
                    title={section.title}
                    defaultOpen={section.defaultOpen ?? true}
                    modified={inspector.isSectionModified(section.id)}
                    onReset={() => inspector.resetSection(section.id)}
                  >
                    {section.controls.map((control, idx) => (
                      <ControlRenderer
                        key={control.type === 'action' ? control.id : `${control.key}-${idx}`}
                        control={control}
                        inspector={inspector}
                        accentColor={accentColor}
                      />
                    ))}
                  </FlatCollapsibleSection>
                ))}

                {!isCompact &&
                  customSections.map((ext) => (
                    <FlatCollapsibleSection
                      key={ext.id}
                      title={ext.title}
                      defaultOpen={ext.defaultOpen ?? true}
                      modified={false}
                    >
                      {ext.render()}
                    </FlatCollapsibleSection>
                  ))}
              </TabsPanel>
            )}

            <TabsPanel value="viewport" className="divide-y divide-white/[0.06] outline-none">
              <div className="py-2.5">
                <TelemetrySparkline store={telemetry} accentColor={accentColor} />
              </div>

              <FlatCollapsibleSection
                title="Simulation Clock"
                defaultOpen
                modified={vpState.paused || vpState.timeScale !== 1}
                onReset={() => {
                  viewportControls.setPaused(false);
                  viewportControls.setTimeScale(1);
                }}
              >
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      onClick={() => viewportControls.togglePaused()}
                      className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-2 text-[12px] font-medium text-[#eef1f6] transition-colors hover:bg-white/[0.08] md:py-1.5 md:text-[11.5px]"
                    >
                      {vpState.paused ? (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          <span>Resume</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          <span>Pause</span>
                        </>
                      )}
                    </Button>

                    <Button
                      onClick={() => viewportControls.triggerSceneReset()}
                      className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-2 text-[12px] font-medium text-[#b2bccd] transition-colors hover:bg-white/[0.08] hover:text-white md:py-1.5 md:text-[11.5px]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset</span>
                    </Button>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#848e9f]">
                      <span>Time scale</span>
                      <span className="font-mono text-[#dce2ec]">{vpState.timeScale}×</span>
                    </div>
                    <SegmentedControl
                      value={String(vpState.timeScale)}
                      onValueChange={(next) => {
                        if (next) viewportControls.setTimeScale(Number(next));
                      }}
                      aria-label="Simulation time scale"
                      className="grid w-full grid-cols-4 rounded-lg border border-white/[0.07] bg-black/40 p-0.5"
                    >
                      <SegmentedControlIndicator className="rounded-[6px] bg-white/[0.13]" />
                      {TIME_SCALES.map((item) => (
                        <SegmentedControlItem
                          key={item.value}
                          value={item.value}
                          className="relative z-10 cursor-pointer rounded-[6px] py-1.5 text-center font-mono text-[11px] text-[#7e8798] transition-colors hover:text-[#cfd6e3] data-checked:text-white md:py-1 md:text-[10.5px]"
                        >
                          {item.label}
                        </SegmentedControlItem>
                      ))}
                    </SegmentedControl>
                  </div>
                </div>
              </FlatCollapsibleSection>

              <FlatCollapsibleSection
                title="Output"
                defaultOpen
                modified={vpState.dprMode !== 'auto'}
                onReset={() => viewportControls.setDprMode('auto')}
              >
                <div className="space-y-2.5 pt-1">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#848e9f]">
                      <span>Pixel ratio (DPR)</span>
                      <span className="font-mono text-[#dce2ec]">{vpState.dprMode}</span>
                    </div>
                    <SegmentedControl
                      value={vpState.dprMode}
                      onValueChange={(next) => {
                        if (next) viewportControls.setDprMode(next as DprMode);
                      }}
                      aria-label="Device pixel ratio"
                      className="grid w-full grid-cols-4 rounded-lg border border-white/[0.07] bg-black/40 p-0.5"
                    >
                      <SegmentedControlIndicator className="rounded-[6px] bg-white/[0.13]" />
                      {DPR_MODES.map((item) => (
                        <SegmentedControlItem
                          key={item.value}
                          value={item.value}
                          className="relative z-10 cursor-pointer rounded-[6px] py-1.5 text-center font-mono text-[11px] text-[#7e8798] transition-colors hover:text-[#cfd6e3] data-checked:text-white md:py-1 md:text-[10.5px]"
                        >
                          {item.label}
                        </SegmentedControlItem>
                      ))}
                    </SegmentedControl>
                  </div>

                  <Button
                    onClick={() => void handleCapture()}
                    disabled={capturing}
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2.5 text-[12px] font-medium text-[#dce2ec] transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] disabled:opacity-50 md:px-2.5 md:py-2 md:text-[11.5px]"
                  >
                    <span className="flex items-center gap-2">
                      <Camera className="h-3.5 w-3.5 text-[#8f98a8]" />
                      <span>{capturing ? 'Capturing...' : 'Capture PNG frame'}</span>
                    </span>
                    <span className="font-mono text-[10px] text-[#6d7687]">PNG</span>
                  </Button>

                  {isCompact && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <Button
                        onClick={() => {
                          onToggleOpen();
                          onHideHud();
                        }}
                        className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-2 text-[12px] font-medium text-[#b2bccd] transition-colors hover:bg-white/[0.08] hover:text-white"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Hide HUD</span>
                      </Button>

                      <Button
                        onClick={onToggleFullscreen}
                        className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-2 text-[12px] font-medium text-[#b2bccd] transition-colors hover:bg-white/[0.08] hover:text-white"
                      >
                        {isFullscreen ? (
                          <>
                            <Minimize2 className="h-3.5 w-3.5" />
                            <span>Exit full</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3.5 w-3.5" />
                            <span>Fullscreen</span>
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              </FlatCollapsibleSection>
            </TabsPanel>

            {customTabs.map((tab) => (
              <TabsPanel key={tab.id} value={tab.id} className="py-3 outline-none">
                {tab.render()}
              </TabsPanel>
            ))}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar
          orientation="vertical"
          className="flex w-1.5 touch-none select-none p-[1px]"
        >
          <ScrollAreaThumb className="relative flex-1 rounded-full bg-white/[0.15] transition-colors hover:bg-white/[0.28]" />
        </ScrollAreaScrollbar>
      </ScrollArea>
    </Tabs>
  );

  /* Mobile / Narrow Viewport (<768px): Apple-Maps-style non-modal Peek -> Modal Expand @ui-sdk/react Drawer */
  if (isCompact) {
    return (
      <Drawer
        open={open && hudVisible}
        onOpenChange={(next) => {
          if (next !== open) onToggleOpen();
        }}
        side="bottom"
        snapPoints={['46%', '82%']}
        defaultSnapPoint="46%"
        modalAbove="46%"
        closeOnOutsidePress={false}
      >
        <DrawerBackdrop className="fixed inset-0 z-30 bg-black/45 transition-opacity duration-200 data-[interactive]:pointer-events-none data-[interactive]:opacity-0" />
        <DrawerContent
          aria-label="Studio Inspector"
          className="z-40 flex h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border-x border-t border-white/[0.14] bg-[#0b0e14]/86 pb-[env(safe-area-inset-bottom)] text-[#eef1f6] shadow-[0_-16px_48px_rgba(0,0,0,0.58)] backdrop-blur-2xl backdrop-saturate-150 outline-none"
        >
          <DrawerHandle
            aria-label="Resize controls drawer"
            className="flex w-full shrink-0 cursor-grab items-center justify-center pt-2.5 pb-1.5 active:cursor-grabbing"
          >
            <span className="h-1 w-10 rounded-full bg-white/[0.24]" />
          </DrawerHandle>

          <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-4 pb-1">
            <DrawerTitle className="flex min-w-0 items-center gap-2 text-[13px] font-semibold tracking-[-0.01em] text-[#eef1f6]">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
              <span className="truncate">{inspector?.title ?? meta.title}</span>
            </DrawerTitle>

            <div className="flex shrink-0 items-center gap-1">
              {isModified && (
                <Button
                  onClick={() => inspector?.resetAll()}
                  aria-label="Reset all parameters"
                  className="flex h-8 cursor-pointer items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#b8c1d1] transition-colors hover:bg-white/[0.09] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </Button>
              )}

              <Button
                onClick={() => viewportControls.togglePaused()}
                aria-label={vpState.paused ? 'Resume simulation' : 'Pause simulation'}
                className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors ${
                  vpState.paused
                    ? 'bg-[#f0b857]/20 text-[#f5cb7a]'
                    : 'text-[#a4aec0] hover:bg-white/[0.1] hover:text-white'
                }`}
              >
                {vpState.paused ? (
                  <Play className="h-3.5 w-3.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
              </Button>

              <DrawerClose
                aria-label="Close controls"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[#a4aec0] transition-colors hover:bg-white/[0.1] hover:text-white"
              >
                <X className="h-4 w-4" />
              </DrawerClose>
            </div>
          </div>

          {inspectorTabsBody}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <aside
      aria-label="Studio Inspector"
      className={`fixed top-3 right-3 z-20 flex w-[304px] flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b0e14]/76 shadow-[0_12px_36px_rgba(0,0,0,0.32)] backdrop-blur-sm transition-opacity duration-200 ${
        hudVisible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Permanent 40px top instrument bar — every control stays pixel-locked open or folded */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
          <span className="truncate text-[12px] font-semibold tracking-[-0.01em] text-[#eef1f6]">
            {inspector?.title ?? meta.title}
          </span>
        </button>

        <Toolbar aria-label="Inspector toolbar" className="flex shrink-0 items-center gap-0.5">
          {/* Fixed-footprint Reset slot — fades in/out with 0px horizontal shift */}
          <ToolbarButton
            onClick={() => inspector?.resetAll()}
            disabled={!isModified}
            aria-label="Reset all parameters"
            className={`flex h-6 w-6 items-center justify-center rounded-md text-[#7c8596] transition-all duration-150 ${
              isModified
                ? 'cursor-pointer opacity-100 hover:bg-white/[0.07] hover:text-white'
                : 'pointer-events-none scale-90 opacity-0'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </ToolbarButton>

          {vpState.hasSoundscape && (
            <ToolbarButton
              onClick={() => void viewportControls.toggleSoundMuted()}
              aria-label={vpState.soundMuted ? 'Unmute soundscape' : 'Mute soundscape'}
              aria-pressed={!vpState.soundMuted}
              className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors ${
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
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </ToolbarButton>
          )}

          <ToolbarButton
            onClick={() => viewportControls.togglePaused()}
            aria-label={vpState.paused ? 'Resume simulation' : 'Pause simulation'}
            className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors ${
              vpState.paused
                ? 'bg-[#f0b857]/20 text-[#f5cb7a]'
                : 'text-[#a4aec0] hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            {vpState.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </ToolbarButton>

          <ToolbarButton
            onClick={onHideHud}
            aria-label="Hide HUD"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#a4aec0] transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </ToolbarButton>

          <ToolbarButton
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#a4aec0] transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </ToolbarButton>

          <ToolbarSeparator className="mx-0.5 h-3.5 w-px bg-white/[0.12]" />

          {/* Spatial-anchor fold toggle: same button, same pixel position, chevron rotates smoothly */}
          <ToolbarButton
            onClick={onToggleOpen}
            aria-label={open ? 'Collapse Inspector' : 'Expand Inspector'}
            aria-expanded={open}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#c5cddb] transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-250 ease-[cubic-bezier(0.45,0,0.1,1)] ${
                open ? 'rotate-180' : 'rotate-0'
              }`}
            />
          </ToolbarButton>
        </Toolbar>
      </div>

      {/* Smoothly folding body powered by @ui-sdk/react/collapsible */}
      <Collapsible open={open} onOpenChange={(next) => next !== open && onToggleOpen()}>
        <CollapsiblePanel>
          <div className="flex max-h-[calc(100dvh-4.25rem)] flex-col">
            {inspectorTabsBody}

            <Separator className="h-px bg-white/[0.07]" />
            <div className="flex h-8 shrink-0 items-center justify-between px-3.5 text-[10px] text-[#606878]">
              <span>Shift fine · 2× reset</span>
              <Popover>
                <PopoverTrigger className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[#7e8798] transition-colors hover:bg-white/[0.06] hover:text-[#dce2ec]">
                  <Keyboard className="h-3 w-3" />
                  <span>Shortcuts</span>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  align="end"
                  sideOffset={8}
                  aria-label="Keyboard shortcuts"
                  className="z-50 w-[236px] rounded-xl border border-white/[0.1] bg-[#0b0d12]/96 p-3 text-[11px] text-[#9aa4b4] shadow-[0_24px_56px_rgba(0,0,0,0.78)] backdrop-blur-2xl"
                >
                  <div className="mb-2 font-medium text-[#eef1f6]">Keyboard shortcuts</div>
                  <div className="space-y-1.5">
                    <ShortcutRow label="Pause / Resume clock" keys="Space" />
                    <ShortcutRow label="Reset camera & scene" keys="R" />
                    <ShortcutRow label="Camera shots (in scene)" keys="1 – 4" />
                    <ShortcutRow label="Fold / Expand Inspector" keys="C" />
                    <ShortcutRow label="Hide / Show HUD" keys="H" />
                    <ShortcutRow label="Toggle Fullscreen" keys="F" />
                    {vpState.hasSoundscape && <ShortcutRow label="Mute / Unmute audio" keys="M" />}
                    <ShortcutRow label="Fine slider scrub" keys="Shift + Drag" />
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </aside>
  );
}

function ShortcutRow({ label, keys }: { label: string; keys: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <kbd className="rounded border border-white/[0.1] bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9.5px] text-[#dce2ec]">
        {keys}
      </kbd>
    </div>
  );
}

interface FlatCollapsibleSectionProps {
  title: string;
  defaultOpen: boolean;
  modified: boolean;
  onReset?: () => void;
  children: ReactNode;
}

/**
 * Fixed-height 28px section header with a permanently reserved 24×24 Reset slot.
 * Modifying any value NEVER causes a single pixel of vertical or horizontal jump.
 */
function FlatCollapsibleSection({
  title,
  defaultOpen,
  modified,
  onReset,
  children,
}: FlatCollapsibleSectionProps) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="py-2">
      <div className="flex h-7 items-center justify-between gap-2">
        <CollapsibleTrigger className="group flex flex-1 cursor-pointer items-center gap-1.5 text-left outline-none">
          <ChevronDown className="h-3 w-3 shrink-0 text-[#666f80] transition-transform duration-150 group-data-closed:-rotate-90" />
          <span className="truncate text-[11px] font-semibold tracking-[0.01em] text-[#cfd6e3] transition-colors group-hover:text-white">
            {title}
          </span>
        </CollapsibleTrigger>

        {onReset && (
          <Button
            onClick={onReset}
            disabled={!modified}
            aria-label={`Reset ${title}`}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#758094] transition-all duration-150 ${
              modified
                ? 'cursor-pointer opacity-100 hover:bg-white/[0.07] hover:text-white'
                : 'pointer-events-none scale-90 opacity-0'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
          </Button>
        )}
      </div>

      <CollapsiblePanel>
        <div className="space-y-0.5 pt-1.5">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function ControlRenderer({
  control,
  inspector,
  accentColor,
}: {
  control: InspectorControlSpec;
  inspector: RegisteredInspector;
  accentColor: string;
}) {
  if (control.type === 'action') {
    return <PrecisionAction spec={control} accentColor={accentColor} />;
  }

  const rawValue = inspector.values[control.key];
  const rawDefault = inspector.defaults[control.key];

  if (control.type === 'slider') {
    return (
      <PrecisionSlider
        spec={control}
        value={typeof rawValue === 'number' ? rawValue : control.min}
        defaultValue={typeof rawDefault === 'number' ? rawDefault : control.min}
        modified={inspector.isKeyModified(control.key)}
        accentColor={accentColor}
        onChange={(next) => inspector.setValue(control.key, next)}
      />
    );
  }

  if (control.type === 'toggle') {
    return (
      <PrecisionToggle
        spec={control}
        value={Boolean(rawValue)}
        accentColor={accentColor}
        onChange={(next) => inspector.setValue(control.key, next)}
      />
    );
  }

  if (control.type === 'segmented') {
    return (
      <PrecisionSegmented
        spec={control}
        value={typeof rawValue === 'string' ? rawValue : (control.options[0]?.value ?? '')}
        onChange={(next) => inspector.setValue(control.key, next)}
      />
    );
  }

  if (control.type === 'color') {
    return (
      <PrecisionColor
        spec={control}
        value={typeof rawValue === 'string' ? rawValue : '#ffffff'}
        onChange={(next) => inspector.setValue(control.key, next)}
      />
    );
  }

  if (control.type === 'vec2') {
    const vecVal: Vec2Value =
      typeof rawValue === 'object' && rawValue !== null ? rawValue : { x: 0, y: 0 };
    const vecDef: Vec2Value =
      typeof rawDefault === 'object' && rawDefault !== null ? rawDefault : { x: 0, y: 0 };
    return (
      <PrecisionVec2Pad
        spec={control}
        value={vecVal}
        defaultValue={vecDef}
        accentColor={accentColor}
        onChange={(next) => inspector.setValue(control.key, next)}
      />
    );
  }

  return null;
}
