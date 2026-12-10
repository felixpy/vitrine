import { useSceneInspector } from '@engine/core/inspector';
import { useSceneRuntime } from '@engine/core/scene-context';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { Button } from '@ui-sdk/react/button';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { Separator } from '@ui-sdk/react/separator';
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from '@ui-sdk/react/slider';
import { ChevronUp, Gauge, Radio } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  type CirrusSceneInternalHandle,
  type CockpitToastEvent,
  createCirrusFlightScene,
} from './scene';
import {
  CAMERA_SHOTS,
  CRUISE_FLIGHT_LEVEL,
  DEFAULT_CIRRUS_PARAMS,
  getRadioStation,
  RADIO_STATIONS,
  REGION_SPAWNS,
  TIME_OF_DAY_PRESETS,
  WEATHER_OPTIONS,
  type CameraMode,
  type CirrusParams,
  type FlightTelemetry,
  type RadioStationId,
  type RegionPreset,
  type WeatherPreset,
} from './types';

const REGION_LIST: readonly RegionPreset[] = [
  'swiss-alps',
  'norwegian-fjords',
  'sf-bay',
  'open-ocean',
];

const WEATHER_SHORT_LABELS: Record<WeatherPreset, string> = {
  'golden-cumulus': 'Golden',
  'clear-alpine': 'Clear',
  'overcast-rain': 'Rain',
  thunderstorm: 'Storm',
  'imc-storm': 'IMC Blind',
};

type TimeOfDayPresetId = (typeof TIME_OF_DAY_PRESETS)[number]['id'];

function resolveClosestTimePreset(sunElevation: number, sunAzimuth: number): TimeOfDayPresetId {
  let closest = TIME_OF_DAY_PRESETS[0];
  let bestErr = Number.POSITIVE_INFINITY;
  for (const preset of TIME_OF_DAY_PRESETS) {
    const err =
      Math.abs(sunElevation - preset.sunElevation) * 3 +
      Math.abs(sunAzimuth - preset.sunAzimuth) * 0.2;
    if (err < bestErr) {
      bestErr = err;
      closest = preset;
    }
  }
  return closest?.id ?? 'sunset';
}

function MiniAttitudeIndicator({
  rollDeg,
  pitchDeg,
  size = 26,
  showTicks = false,
}: {
  rollDeg: number;
  pitchDeg: number;
  size?: number;
  showTicks?: boolean;
}) {
  const clipId = useId();
  const clampedRoll = Math.max(-45, Math.min(45, rollDeg));
  const pitchShift = Math.max(-6, Math.min(6, pitchDeg * 0.45));

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 26 26"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="13" cy="13" r="11.2" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g
          transform={`rotate(${-clampedRoll.toFixed(1)} 13 13) translate(0 ${pitchShift.toFixed(1)})`}
        >
          <rect x="-8" y="-12" width="42" height="25" fill="#144f96" />
          <rect x="-8" y="13" width="42" height="25" fill="#593a1d" />
          <line x1="-6" y1="13" x2="32" y2="13" stroke="#e2eeff" strokeWidth="1.2" />
          {showTicks && (
            <>
              <line x1="9.5" y1="8.5" x2="16.5" y2="8.5" stroke="#cfe4ff" strokeWidth="0.85" />
              <line x1="10.5" y1="17.5" x2="15.5" y2="17.5" stroke="#e6d3bd" strokeWidth="0.85" />
            </>
          )}
        </g>
      </g>
      <path
        d="M5.5 13h4.2M16.3 13h4.2M10.2 14.5L13 12.2l2.8 2.3"
        fill="none"
        stroke="#ffd426"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="13"
        cy="13"
        r="11.2"
        fill="none"
        stroke="rgba(226,238,255,0.28)"
        strokeWidth="1"
      />
    </svg>
  );
}

function ExternalFlightInstrumentDock({
  telemetry,
  activeWeather,
  sunElevation,
  sunAzimuth,
  activeRadioStation,
  expanded,
  onExpandedChange,
  onSelectWeather,
  onSelectTimeOfDay,
  onCycleRadio,
  onEnterCockpit,
}: {
  telemetry: FlightTelemetry | null;
  activeWeather: WeatherPreset;
  sunElevation: number;
  sunAzimuth: number;
  activeRadioStation: RadioStationId;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onSelectWeather: (weather: WeatherPreset) => void;
  onSelectTimeOfDay: (sunElevation: number, sunAzimuth: number) => void;
  onCycleRadio: () => void;
  onEnterCockpit: () => void;
}) {
  const collapseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
      }
    };
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    onExpandedChange(true);
  }, [onExpandedChange]);

  const handleMouseLeave = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
    }
    collapseTimerRef.current = window.setTimeout(() => {
      onExpandedChange(false);
      collapseTimerRef.current = null;
    }, 120);
  }, [onExpandedChange]);

  const tasKt = Math.round(telemetry?.tasKt ?? 213);
  const flStr = telemetry ? `FL${Math.round(telemetry.altFt / 100)}` : CRUISE_FLIGHT_LEVEL;
  const hdgNum = telemetry ? ((Math.round(telemetry.headingDeg) % 360) + 360) % 360 || 360 : 340;
  const hdgStr = `${String(hdgNum).padStart(3, '0')}°`;
  const oatStr = `${Math.round(telemetry?.oatC ?? -56)}°C`;
  const rollDeg = telemetry?.rollDeg ?? 0;
  const pitchDeg = telemetry?.pitchDeg ?? 0;

  const weatherLabel = WEATHER_SHORT_LABELS[activeWeather];
  const isStormWeather = activeWeather === 'imc-storm' || activeWeather === 'thunderstorm';
  const activeTimePresetId = resolveClosestTimePreset(sunElevation, sunAzimuth);
  const radioSpec = getRadioStation(activeRadioStation);
  const isRadioOn = activeRadioStation !== 'off';

  return (
    <section
      aria-label="External flight quick-deck"
      data-expanded={expanded ? 'true' : 'false'}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleMouseEnter}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          handleMouseLeave();
        }
      }}
      className={`pointer-events-auto fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-20 hidden -translate-x-1/2 flex-col overflow-hidden border transition-[width,border-radius,background-color,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] [@media(min-width:1180px)_and_(min-height:640px)]:flex ${
        expanded
          ? 'w-[544px] rounded-2xl border-white/[0.16] bg-[#080d17]/88 shadow-[0_18px_48px_rgba(0,0,0,0.5)] backdrop-blur-xl backdrop-saturate-150'
          : 'w-[304px] rounded-[17px] border-white/[0.12] bg-[#0b0e14]/74 shadow-[0_8px_28px_rgba(0,0,0,0.28)] backdrop-blur-sm hover:border-white/[0.2] hover:bg-[#0b0e14]/84'
      }`}
    >
      {/* Expanded Aviation Quick-Deck */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          expanded
            ? 'pointer-events-auto grid-rows-[1fr] opacity-100'
            : 'pointer-events-none grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div className="w-[544px] space-y-2.5 px-3.5 py-3">
            {/* Header Row: Live Attitude Horizon + Flight Tape + Cockpit CTA */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MiniAttitudeIndicator rollDeg={rollDeg} pitchDeg={pitchDeg} size={26} showTicks />
                <div className="flex items-center gap-2 font-mono text-[11px] tracking-tight tabular-nums text-[#dce4f0]">
                  <span className="font-semibold text-white">{tasKt} KTAS</span>
                  <span className="text-white/20">·</span>
                  <span className="text-sky-200">{flStr}</span>
                  <span className="text-white/20">·</span>
                  <span className="text-[#cbd6e8]">{hdgStr}</span>
                  <span className="text-white/20">·</span>
                  <span className="text-[#95a3ba]">OAT {oatStr}</span>
                </div>
              </div>

              <Button
                type="button"
                onClick={onEnterCockpit}
                title="Enter 2024 G7 Cockpit (2)"
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/45 bg-sky-500/18 px-2.5 text-[11px] font-medium whitespace-nowrap text-sky-100 transition-colors hover:border-sky-400/70 hover:bg-sky-500/28 hover:text-white"
              >
                <Gauge className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                <span>Cockpit</span>
              </Button>
            </div>

            <Separator orientation="horizontal" className="h-px w-full bg-white/[0.1]" />

            {/* Weather Row: All 5 Weather Presets */}
            <div className="grid grid-cols-5 gap-1.5">
              {WEATHER_OPTIONS.map((opt) => {
                const isActive = opt.id === activeWeather;
                const isAlert = opt.id === 'imc-storm' || opt.id === 'thunderstorm';
                return (
                  <Button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectWeather(opt.id)}
                    className={
                      isActive
                        ? isAlert
                          ? 'flex h-7 cursor-pointer items-center justify-center rounded-lg border border-amber-400/55 bg-amber-500/22 px-1.5 text-[11px] font-medium whitespace-nowrap text-amber-100 transition-colors hover:border-amber-400/75 hover:bg-amber-500/30'
                          : 'flex h-7 cursor-pointer items-center justify-center rounded-lg border border-sky-400/50 bg-sky-500/20 px-1.5 text-[11px] font-medium whitespace-nowrap text-sky-100 transition-colors hover:border-sky-400/70 hover:bg-sky-500/28'
                        : 'flex h-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] px-1.5 text-[11px] font-medium whitespace-nowrap text-[#c4cedf] transition-colors hover:border-white/[0.18] hover:bg-white/[0.08] hover:text-white'
                    }
                  >
                    {WEATHER_SHORT_LABELS[opt.id]}
                  </Button>
                );
              })}
            </div>

            {/* Time of Day SegmentedControl + Live Cabin Radio Button */}
            <div className="flex items-center gap-2">
              <SegmentedControl<TimeOfDayPresetId>
                key={expanded ? 'time-open' : 'time-closed'}
                value={activeTimePresetId}
                onValueChange={(nextId) => {
                  const found = TIME_OF_DAY_PRESETS.find((preset) => preset.id === nextId);
                  if (found) {
                    onSelectTimeOfDay(found.sunElevation, found.sunAzimuth);
                  }
                }}
                aria-label="Time of day"
                className="grid flex-1 grid-flow-col auto-cols-fr rounded-lg border border-white/[0.08] bg-black/45 p-0.5"
              >
                <SegmentedControlIndicator className="rounded-[6px] bg-amber-400/22 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]" />
                {TIME_OF_DAY_PRESETS.map((preset) => (
                  <SegmentedControlItem
                    key={preset.id}
                    value={preset.id}
                    className="relative z-10 cursor-pointer rounded-[6px] px-2 py-1 text-center text-[11px] font-medium text-[#8b96a9] transition-colors hover:text-[#dce4f0] data-checked:text-amber-100"
                  >
                    {preset.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>

              <Separator orientation="vertical" className="h-5 w-px shrink-0 bg-white/[0.12]" />

              <Button
                type="button"
                onClick={onCycleRadio}
                title="Cycle Cabin Radio (B)"
                className={
                  isRadioOn
                    ? 'flex h-7 min-w-[124px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/18 px-2.5 font-mono text-[10.5px] font-medium whitespace-nowrap text-emerald-100 transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/26'
                    : 'flex h-7 min-w-[124px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[11px] font-medium whitespace-nowrap text-[#9ca8bc] transition-colors hover:border-white/[0.18] hover:bg-white/[0.08] hover:text-white'
                }
              >
                <Radio
                  className={
                    isRadioOn
                      ? 'h-3 w-3 shrink-0 text-emerald-300'
                      : 'h-3 w-3 shrink-0 text-[#7d899d]'
                  }
                />
                <span>
                  {isRadioOn ? `${radioSpec.freqMhz} ${radioSpec.callsign}` : 'Radio Off'}
                </span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsed Capsule Strip (matches bottom-left TelemetryStrip visual footprint) */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          expanded
            ? 'pointer-events-none grid-rows-[0fr] opacity-0'
            : 'pointer-events-auto grid-rows-[1fr] opacity-100'
        }`}
      >
        <div className="overflow-hidden">
          <div className="flex h-[34px] w-[304px] items-center justify-between px-3 font-mono text-[11px] tracking-tight text-[#d6dce8]">
            <div className="flex items-center gap-2">
              <MiniAttitudeIndicator rollDeg={rollDeg} pitchDeg={pitchDeg} size={18} />
              <div className="flex items-center gap-1.5 tabular-nums">
                <span className="font-medium text-[#f4f7fc]">{tasKt} KT</span>
                <span className="text-white/25">·</span>
                <span className="text-[#9cc6ff]">{flStr}</span>
                <span className="text-white/25">·</span>
                <span className="text-[#c5d0e3]">{hdgStr}</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Separator orientation="vertical" className="h-2.5 w-px bg-white/[0.16]" />
              <span
                className={`font-sans text-[11px] font-medium whitespace-nowrap ${
                  isStormWeather ? 'text-amber-200' : 'text-[#d8e1f0]'
                }`}
              >
                {weatherLabel}
              </span>
              <ChevronUp className="h-3 w-3 shrink-0 text-[#8b96a9]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function WeatherRegimeSection({
  activeWeather,
  onSelectWeather,
}: {
  activeWeather: WeatherPreset;
  onSelectWeather: (weather: WeatherPreset) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5 pt-1">
      {WEATHER_OPTIONS.map((opt) => {
        const isActive = opt.id === activeWeather;
        const isAlert = opt.id === 'imc-storm';
        return (
          <Button
            key={opt.id}
            onClick={() => onSelectWeather(opt.id)}
            className={
              isActive
                ? isAlert
                  ? 'flex cursor-pointer items-center justify-between rounded-lg border border-amber-400/55 bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-100 transition-colors hover:border-amber-400/75 hover:bg-amber-500/28'
                  : 'flex cursor-pointer items-center justify-between rounded-lg border border-sky-400/45 bg-sky-500/18 px-2.5 py-1.5 text-[11px] font-medium text-sky-100 transition-colors hover:border-sky-400/65 hover:bg-sky-500/25'
                : 'flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-[#cfd6e3] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white'
            }
          >
            <span className="truncate">{opt.label}</span>
            <span className="font-mono text-[9px] opacity-70">{opt.tag}</span>
          </Button>
        );
      })}
    </div>
  );
}

function TimeOfDaySection({
  sunElevation,
  sunAzimuth,
  onSelectTimeOfDay,
}: {
  sunElevation: number;
  sunAzimuth: number;
  onSelectTimeOfDay: (sunElevation: number, sunAzimuth: number) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-1.5 pt-1">
      {TIME_OF_DAY_PRESETS.map((preset) => {
        const isActive =
          Math.abs(sunElevation - preset.sunElevation) <= 1.2 &&
          Math.abs(sunAzimuth - preset.sunAzimuth) <= 10;
        return (
          <Button
            key={preset.id}
            onClick={() => onSelectTimeOfDay(preset.sunElevation, preset.sunAzimuth)}
            className={
              isActive
                ? 'flex cursor-pointer items-center justify-center rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-1.5 text-[11px] font-medium text-amber-100 transition-colors hover:border-amber-400/70 hover:bg-amber-500/28'
                : 'flex cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1.5 text-[11px] font-medium text-[#cfd6e3] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white'
            }
          >
            {preset.label}
          </Button>
        );
      })}
    </div>
  );
}

function CabinRadioSection({
  activeStation,
  volume,
  onSelectStation,
  onVolumeChange,
}: {
  activeStation: RadioStationId;
  volume: number;
  onSelectStation: (stationId: RadioStationId) => void;
  onVolumeChange: (volume: number) => void;
}) {
  const activeSpec = getRadioStation(activeStation);
  const volumePct = Math.round(volume * 100);

  return (
    <div className="space-y-2.5 pt-1">
      <div className="flex items-center justify-between text-[11px] text-[#848e9f]">
        <span>COM1 · Press B to cycle</span>
        <span
          className={
            activeStation === 'off' ? 'font-mono text-[#7c8799]' : 'font-mono text-emerald-300'
          }
        >
          {activeSpec.freqMhz} {activeSpec.callsign}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-1">
        {RADIO_STATIONS.map((station) => {
          const isActive = station.id === activeStation;
          return (
            <Button
              key={station.id}
              onClick={() => onSelectStation(station.id)}
              className={
                isActive
                  ? 'flex cursor-pointer items-center justify-between rounded-lg border border-emerald-400/45 bg-emerald-500/16 px-2.5 py-1.5 text-[11px] font-medium text-emerald-100 transition-colors hover:border-emerald-400/65 hover:bg-emerald-500/24'
                  : 'flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-[#cfd6e3] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white'
              }
            >
              <span className="truncate">{station.label}</span>
              <span className="ml-2 shrink-0 font-mono text-[9.5px] opacity-75">
                {station.freqMhz} · {station.genre}
              </span>
            </Button>
          );
        })}
      </div>

      <div className="pt-0.5">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#848e9f]">
          <span>Cabin radio volume</span>
          <span className="font-mono text-[#dce2ec]">{volumePct}%</span>
        </div>
        <Slider
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onValueChange={(next) => {
            const v = Array.isArray(next) ? (next[0] ?? volume) : next;
            onVolumeChange(v);
          }}
          aria-label="Cabin radio volume"
        >
          <SliderControl className="relative flex h-5 w-full cursor-pointer items-center touch-none">
            <SliderTrack className="relative h-1 w-full rounded-full bg-white/[0.12]">
              <SliderIndicator className="h-full rounded-full bg-emerald-400/80" />
              <SliderThumb className="block h-3.5 w-3.5 rounded-full border border-white/60 bg-white shadow-sm" />
            </SliderTrack>
          </SliderControl>
        </Slider>
      </div>
    </div>
  );
}

function RealEarthRegionSection({
  activeRegion,
  onSelectRegion,
}: {
  activeRegion: RegionPreset;
  onSelectRegion: (region: RegionPreset) => void;
}) {
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between text-[11px] text-[#848e9f]">
        <span>Cruise {CRUISE_FLIGHT_LEVEL} · 12,000 m</span>
        <span className="font-mono text-[#dce2ec]">{REGION_SPAWNS[activeRegion].icao}</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {REGION_LIST.map((regionId) => {
          const spec = REGION_SPAWNS[regionId];
          const isActive = regionId === activeRegion;
          return (
            <Button
              key={regionId}
              onClick={() => onSelectRegion(regionId)}
              className={
                isActive
                  ? 'flex cursor-pointer items-center justify-between rounded-lg border border-sky-400/45 bg-sky-500/18 px-2.5 py-1.5 text-[11px] font-medium text-sky-100 transition-colors hover:border-sky-400/65 hover:bg-sky-500/25'
                  : 'flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-[#cfd6e3] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white'
              }
            >
              <span className="truncate">{spec.label}</span>
              <span className="font-mono text-[9.5px] opacity-70">{spec.icao}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function CameraShotsSection({
  activeMode,
  onSelectShot,
}: {
  activeMode: CameraMode;
  onSelectShot: (shotId: number) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5 pt-1">
      {CAMERA_SHOTS.map((shot) => {
        const isActive = shot.mode === activeMode;
        return (
          <Button
            key={shot.id}
            onClick={() => onSelectShot(shot.id)}
            className={
              isActive
                ? 'flex cursor-pointer items-center justify-between rounded-lg border border-sky-400/45 bg-sky-500/18 px-2.5 py-1.5 text-[11px] font-medium text-sky-100 transition-colors hover:border-sky-400/65 hover:bg-sky-500/25'
                : 'flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-[#cfd6e3] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white'
            }
          >
            <span className="truncate">{shot.label}</span>
            <span className="font-mono text-[9.5px] opacity-70">{shot.id}</span>
          </Button>
        );
      })}
    </div>
  );
}

function FlightTelemetrySection({ telemetry }: { telemetry: FlightTelemetry | null }) {
  if (!telemetry) {
    return (
      <div className="pt-1 text-[11px] text-[#7c8799]">
        Initializing Garmin G1000 flight telemetry...
      </div>
    );
  }

  const hdg = String(((Math.round(telemetry.headingDeg) % 360) + 360) % 360 || 360).padStart(
    3,
    '0',
  );
  const bankSign = telemetry.rollDeg > 0.5 ? 'R' : telemetry.rollDeg < -0.5 ? 'L' : '';
  const bankStr = `${bankSign}${Math.abs(Math.round(telemetry.rollDeg))}°`;
  const flStr = `FL${Math.round(telemetry.altFt / 100)}`;

  const rows: readonly [string, string][] = [
    ['IAS / TAS', `${Math.round(telemetry.iasKt)} / ${Math.round(telemetry.tasKt)} kt`],
    ['ALT / AGL', `${flStr} · ${Math.round(telemetry.aglFt).toLocaleString()} AGL`],
    ['HDG / BANK', `${hdg}° · ${bankStr}`],
    ['WPT / OAT', `${telemetry.activeWaypoint} · ${Math.round(telemetry.oatC)}°C`],
    ['RPM / THR', `${Math.round(telemetry.rpm)} · ${Math.round(telemetry.throttle * 100)}%`],
  ];

  return (
    <div className="space-y-1 pt-1 font-mono text-[10.5px]">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex items-center justify-between rounded-md bg-white/[0.025] px-2 py-1"
        >
          <span className="text-[#7e8a9e]">{label}</span>
          <span className="text-[#dce4f0]">{value}</span>
        </div>
      ))}
    </div>
  );
}

export default function ThreeCirrusFlightPage() {
  const { viewportControls, inspectorStore } = useSceneRuntime();
  const handleRef = useRef<CirrusSceneInternalHandle | null>(null);
  const [activeCameraMode, setActiveCameraMode] = useState<CameraMode>(
    DEFAULT_CIRRUS_PARAMS.cameraMode,
  );
  const [activeWeather, setActiveWeather] = useState<WeatherPreset>(DEFAULT_CIRRUS_PARAMS.weather);
  const [activeRegion, setActiveRegion] = useState<RegionPreset>(DEFAULT_CIRRUS_PARAMS.region);
  const [activeSunElevation, setActiveSunElevation] = useState<number>(
    DEFAULT_CIRRUS_PARAMS.sunElevation,
  );
  const [activeSunAzimuth, setActiveSunAzimuth] = useState<number>(
    DEFAULT_CIRRUS_PARAMS.sunAzimuth,
  );
  const [activeRadioStation, setActiveRadioStation] = useState<RadioStationId>(
    DEFAULT_CIRRUS_PARAMS.radioStation,
  );
  const [activeRadioVolume, setActiveRadioVolume] = useState<number>(
    DEFAULT_CIRRUS_PARAMS.radioVolume,
  );
  const [cockpitToast, setCockpitToast] = useState<CockpitToastEvent | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [telemetry, setTelemetry] = useState<FlightTelemetry | null>(null);
  const [dockExpanded, setDockExpanded] = useState(false);
  const isCleanMode =
    typeof window !== 'undefined' &&
    (() => {
      const q = new URLSearchParams(window.location.search);
      return q.get('clean') === '1' || q.get('hud') === '0' || q.has('clean');
    })();
  const [hudVisible, setHudVisible] = useState(!isCleanMode);

  useEffect(() => {
    if (isCleanMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() === 'h') {
        setHudVisible((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCleanMode]);

  const showCockpitToast = useCallback(
    (toast: CockpitToastEvent) => {
      if (isCleanMode) return;
      setCockpitToast(toast);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setCockpitToast(null);
        toastTimerRef.current = null;
      }, 1800);
    },
    [isCleanMode],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const params = useSceneInspector<CirrusParams>({
    title: 'Cirrus SR22T G7',
    defaults: DEFAULT_CIRRUS_PARAMS,
    presets: [
      {
        id: 'golden-cumulus',
        label: 'Golden Cumulus',
        values: {
          weather: 'golden-cumulus',
          sunElevation: 16,
          sunAzimuth: 222,
          cloudCoverage: 0.58,
          autopilot: true,
        },
      },
      {
        id: 'clear-alpine',
        label: 'Clear Alpine',
        values: {
          weather: 'clear-alpine',
          sunElevation: 34,
          sunAzimuth: 196,
          cloudCoverage: 0.24,
          autopilot: true,
        },
      },
      {
        id: 'overcast-rain',
        label: 'Overcast Rain',
        values: {
          weather: 'overcast-rain',
          sunElevation: 19,
          sunAzimuth: 208,
          cloudCoverage: 0.84,
          autopilot: true,
        },
      },
      {
        id: 'thunderstorm',
        label: 'Thunderstorm',
        values: {
          weather: 'thunderstorm',
          sunElevation: 12,
          sunAzimuth: 228,
          cloudCoverage: 0.92,
          autopilot: true,
        },
      },
      {
        id: 'imc-storm',
        label: 'IMC Blind',
        values: {
          weather: 'imc-storm',
          sunElevation: 14,
          sunAzimuth: 224,
          cloudCoverage: 0.95,
          autopilot: true,
        },
      },
    ],
    sections: [
      {
        id: 'atmosphere',
        title: 'Sun & Cloud Density',
        controls: [
          {
            type: 'slider',
            key: 'sunElevation',
            label: 'Sun elevation',
            min: 1.5,
            max: 65,
            step: 0.5,
            unit: '°',
          },
          {
            type: 'slider',
            key: 'sunAzimuth',
            label: 'Sun azimuth',
            min: 0,
            max: 360,
            step: 1,
            unit: '°',
          },
          {
            type: 'slider',
            key: 'cloudCoverage',
            label: 'Cloud coverage',
            min: 0.05,
            max: 0.95,
            step: 0.02,
          },
        ],
      },
      {
        id: 'flight-deck',
        title: 'Flight Deck & Autopilot',
        controls: [
          {
            type: 'toggle',
            key: 'autopilot',
            label: 'Grand Tour Autopilot (P)',
            hint: 'A/D banks left & right at 12,000 m cruise; W/S adjusts airspeed',
          },
          {
            type: 'slider',
            key: 'flaps',
            label: 'Flaps (G)',
            min: 0,
            max: 1,
            step: 0.5,
          },
        ],
      },
    ],
    extensions: [
      {
        id: 'weather-regime',
        title: 'Weather Regime',
        placement: 'section',
        defaultOpen: true,
        render: () => (
          <WeatherRegimeSection
            activeWeather={activeWeather}
            onSelectWeather={(weather) => handleRef.current?.setWeather(weather)}
          />
        ),
      },
      {
        id: 'time-of-day',
        title: 'Time of Day',
        placement: 'section',
        defaultOpen: true,
        render: () => (
          <TimeOfDaySection
            sunElevation={activeSunElevation}
            sunAzimuth={activeSunAzimuth}
            onSelectTimeOfDay={(elev, azim) => handleRef.current?.setTimeOfDay(elev, azim)}
          />
        ),
      },
      {
        id: 'real-earth-region',
        title: 'Real-Earth Region',
        placement: 'section',
        defaultOpen: true,
        render: () => (
          <RealEarthRegionSection
            activeRegion={activeRegion}
            onSelectRegion={(region) => handleRef.current?.setRegion(region)}
          />
        ),
      },
      {
        id: 'camera-shots',
        title: 'Camera Views',
        placement: 'section',
        defaultOpen: true,
        render: () => (
          <CameraShotsSection
            activeMode={activeCameraMode}
            onSelectShot={(shotId) => handleRef.current?.setShot(shotId)}
          />
        ),
      },
      {
        id: 'cabin-radio',
        title: 'Cabin Radio',
        placement: 'section',
        defaultOpen: false,
        render: () => (
          <CabinRadioSection
            activeStation={activeRadioStation}
            volume={activeRadioVolume}
            onSelectStation={(stationId) => handleRef.current?.setRadio(stationId)}
            onVolumeChange={(vol) => handleRef.current?.setRadioVolume(vol)}
          />
        ),
      },
      {
        id: 'flight-telemetry',
        title: 'G1000 Telemetry',
        placement: 'section',
        defaultOpen: false,
        render: () => <FlightTelemetrySection telemetry={telemetry} />,
      },
    ],
    onChange: (key, value) => {
      if (key === 'cameraMode') {
        setActiveCameraMode(value as CameraMode);
      } else if (key === 'weather') {
        setActiveWeather(value as WeatherPreset);
      } else if (key === 'region') {
        setActiveRegion(value as RegionPreset);
      } else if (key === 'sunElevation') {
        setActiveSunElevation(value as number);
      } else if (key === 'sunAzimuth') {
        setActiveSunAzimuth(value as number);
      } else if (key === 'radioStation') {
        setActiveRadioStation(value as RadioStationId);
      } else if (key === 'radioVolume') {
        setActiveRadioVolume(value as number);
      }
    },
  });

  useEffect(() => {
    return viewportControls.registerDirectorActions({
      setShot: (shotId: number) => handleRef.current?.setShot(shotId),
      setWeather: (weather: WeatherPreset) => handleRef.current?.setWeather(weather),
      setRegion: (region: RegionPreset) => handleRef.current?.setRegion(region),
      setTimeOfDay: (sunElevation: number, sunAzimuth?: number) =>
        handleRef.current?.setTimeOfDay(sunElevation, sunAzimuth),
      setCloudCoverage: (coverage: number) => handleRef.current?.setCloudCoverage(coverage),
      setAutopilot: (enabled: boolean) => handleRef.current?.setAutopilot(enabled),
      setFlaps: (flaps: number) => handleRef.current?.setFlaps(flaps),
      setCockpitLook: (yawDeg: number, pitchDeg: number) =>
        handleRef.current?.setCockpitLook(yawDeg, pitchDeg),
      setRadio: (stationId: RadioStationId) => handleRef.current?.setRadio(stationId),
      setRadioVolume: (volume: number) => handleRef.current?.setRadioVolume(volume),
      getTelemetry: () => handleRef.current?.getTelemetry(),
      getMetrics: () => handleRef.current?.getMetrics(),
      reset: () => handleRef.current?.reset(),
    });
  }, [viewportControls]);

  const setup = useCallback(
    async (ctx: ThreeWebGPUContext) => {
      const handle = await createCirrusFlightScene(ctx, params, viewportControls, {
        onParamsSync: (patch) => {
          if (patch.cameraMode !== undefined) {
            setActiveCameraMode(patch.cameraMode);
          }
          if (patch.weather !== undefined) {
            setActiveWeather(patch.weather);
          }
          if (patch.region !== undefined) {
            setActiveRegion(patch.region);
          }
          if (patch.sunElevation !== undefined) {
            setActiveSunElevation(patch.sunElevation);
          }
          if (patch.sunAzimuth !== undefined) {
            setActiveSunAzimuth(patch.sunAzimuth);
          }
          if (patch.radioStation !== undefined) {
            setActiveRadioStation(patch.radioStation);
          }
          if (patch.radioVolume !== undefined) {
            setActiveRadioVolume(patch.radioVolume);
          }
          inspectorStore.notifyMutation();
        },
        onTelemetry: (nextTelemetry) => {
          setTelemetry(nextTelemetry);
        },
        onCockpitToast: showCockpitToast,
      });
      handleRef.current = handle;
      return handle.controller;
    },
    [inspectorStore, params, showCockpitToast, viewportControls],
  );

  return (
    <>
      <ThreeWebGPUViewport
        setup={setup}
        cameraFov={48}
        cameraNear={0.15}
        cameraFar={360000}
        toneMappingExposure={1.0}
      />
      {!isCleanMode && hudVisible && activeCameraMode !== 'cockpit' && (
        <ExternalFlightInstrumentDock
          telemetry={telemetry}
          activeWeather={activeWeather}
          sunElevation={activeSunElevation}
          sunAzimuth={activeSunAzimuth}
          activeRadioStation={activeRadioStation}
          expanded={dockExpanded}
          onExpandedChange={setDockExpanded}
          onSelectWeather={(weather) => handleRef.current?.setWeather(weather)}
          onSelectTimeOfDay={(elev, azim) => handleRef.current?.setTimeOfDay(elev, azim)}
          onCycleRadio={() => handleRef.current?.cycleRadio()}
          onEnterCockpit={() => {
            setDockExpanded(false);
            handleRef.current?.setShot(2);
            showCockpitToast({
              tag: 'CAM 2',
              label: 'G7 Cockpit',
              detail: 'Press 1 for External',
            });
          }}
        />
      )}
      {!isCleanMode && cockpitToast && (
        <output
          aria-live="polite"
          className={`pointer-events-none fixed left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-white/[0.14] bg-[#070d16]/82 px-3.5 py-1.5 text-[11.5px] font-medium text-[#edf2fa] shadow-lg backdrop-blur-md transition-[bottom] duration-200 ${
            dockExpanded && activeCameraMode !== 'cockpit' ? 'bottom-[10.75rem]' : 'bottom-16'
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span className="font-mono text-[10.5px] text-sky-300">{cockpitToast.tag}</span>
          <span>{cockpitToast.label}</span>
          {cockpitToast.detail && (
            <span className="font-mono text-[10px] text-[#8d99ad]">{cockpitToast.detail}</span>
          )}
        </output>
      )}
    </>
  );
}
