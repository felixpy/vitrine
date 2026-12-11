import type { SoundscapeLike } from '@engine/core/viewport-controls';
import type {
  CameraMode,
  FlightAudioHandle,
  FlightTelemetry,
  RadioStationId,
  RadioStatus,
} from '../types';
import { createCabinRadio, type CabinRadioController } from './cabin-radio';
import {
  createAudioGraph,
  disposeAudioGraph,
  MASTER_VOLUME,
  PARAM_UPDATE_INTERVAL_SEC,
  playThunderBurst,
  SPEED_OF_SOUND_MPS,
  updateAudioGraphParams,
  type AudioGraph,
} from './engine-synth';

export type { CabinRadioController };

export interface FlightAudioController extends FlightAudioHandle {
  readonly muted: boolean;
  setRadioStation(id: RadioStationId): void;
  setRadioVolume(volume: number): void;
  getRadioState(): RadioStatus;
  toggleMute(): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createFlightAudio(): FlightAudioController {
  let graph: AudioGraph | null = null;
  let _muted = true;
  let _unlocked = false;
  let disposed = false;
  let paramAccum = 0;
  let stallPhase = 0;
  let imcThunderTimer = 2.4;

  const listeners = new Set<() => void>();
  const pendingTimeouts = new Set<number>();

  function emit(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  const radio = createCabinRadio(() => _muted, emit);

  function scheduleTimeout(fn: () => void, ms: number): void {
    if (disposed) return;
    const id = window.setTimeout(() => {
      pendingTimeouts.delete(id);
      if (!disposed) fn();
    }, ms);
    pendingTimeouts.add(id);
  }

  function ensureGraph(): AudioGraph | null {
    if (disposed) return null;
    if (graph) return graph;
    graph = createAudioGraph();
    return graph;
  }

  async function unlockInternal(): Promise<boolean> {
    if (disposed) return false;
    const g = ensureGraph();
    if (!g) return false;
    try {
      if (g.ctx.state === 'suspended') {
        await g.ctx.resume();
      }
      const wasUnlocked = _unlocked;
      _unlocked = g.ctx.state === 'running';
      if (_unlocked && !wasUnlocked) {
        emit();
      }
      return _unlocked;
    } catch {
      return false;
    }
  }

  function unlock(): void {
    void unlockInternal();
  }

  function setMuted(muted: boolean): void {
    if (disposed || _muted === muted) return;
    _muted = muted;

    if (!muted) {
      void unlockInternal().then((ok) => {
        if (!ok || disposed || _muted || !graph) return;
        const now = graph.ctx.currentTime;
        graph.masterGain.gain.cancelScheduledValues(now);
        graph.masterGain.gain.setTargetAtTime(MASTER_VOLUME, now, 0.14);
      });
    } else if (graph) {
      const now = graph.ctx.currentTime;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
    }

    radio.syncMuteAndPlayback(_muted);
    emit();
  }

  async function toggleMute(): Promise<boolean> {
    if (disposed) return true;
    const nextMuted = !_muted;
    if (!nextMuted) {
      const ok = await unlockInternal();
      if (!ok) return _muted;
    }
    _muted = nextMuted;
    if (graph) {
      const now = graph.ctx.currentTime;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setTargetAtTime(
        nextMuted ? 0.0001 : MASTER_VOLUME,
        now,
        nextMuted ? 0.08 : 0.14,
      );
    }
    radio.syncMuteAndPlayback(_muted);
    emit();
    return _muted;
  }

  function triggerThunder(distanceMeters = 1200): void {
    if (disposed || _muted || !graph || graph.ctx.state !== 'running') return;
    const dist = clamp(distanceMeters, 180, 3200);
    const delayMs = clamp((dist / SPEED_OF_SOUND_MPS) * 1000, 90, 2900);
    const proximity = clamp(1 - (dist - 180) / 3020, 0.25, 1.0);

    scheduleTimeout(() => {
      if (disposed || _muted || !graph || graph.ctx.state !== 'running') return;
      playThunderBurst(graph, proximity, scheduleTimeout);
    }, delayMs);
  }

  function update(
    dt: number,
    telemetry: FlightTelemetry,
    cameraMode: CameraMode,
    rainIntensity: number,
  ): void {
    if (disposed || _muted || !graph || graph.ctx.state !== 'running') return;

    stallPhase += Math.max(0, dt) * 4.5;
    paramAccum += Math.max(0, dt);
    if (paramAccum < PARAM_UPDATE_INTERVAL_SEC) return;
    paramAccum = 0;

    if (telemetry.weather === 'imc-storm') {
      imcThunderTimer -= PARAM_UPDATE_INTERVAL_SEC;
      if (imcThunderTimer <= 0) {
        imcThunderTimer = 3.4 + Math.random() * 3.2;
        triggerThunder(380 + Math.random() * 1100);
      }
    } else {
      imcThunderTimer = 2.0;
    }

    updateAudioGraphParams(graph, telemetry, cameraMode, rainIntensity, stallPhase);
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const id of pendingTimeouts) {
      window.clearTimeout(id);
    }
    pendingTimeouts.clear();
    listeners.clear();
    radio.dispose();

    if (graph) {
      disposeAudioGraph(graph);
      graph = null;
    }
    _unlocked = false;
  }

  const controller: FlightAudioController & SoundscapeLike = {
    get isUnlocked() {
      return _unlocked;
    },
    get muted() {
      return _muted;
    },
    setMuted,
    toggleMute,
    subscribe,
    unlock,
    triggerThunder,
    setRadioStation: radio.setRadioStation,
    setRadioVolume: radio.setRadioVolume,
    getRadioState: radio.getRadioState,
    update,
    dispose,
  };

  return controller;
}
