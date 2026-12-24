import { withBaseUrl } from '@app/paths';
import { createAudioContext, startAudioContext } from '@engine/core/soundscape/audio-context';
import type { SoundscapeLike } from '@engine/core/viewport-controls';
import { type PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { Beat, Bedtime } from './clock';
import type { Combo } from './combo';
import type { Holiday } from './holidays';
import { createBedroomMix, type Bank, type Locate, type Levels } from './mix';
import { locations } from './score';
import { pullDistance } from './bedding';

export function bedroomListener(camera: PerspectiveCamera, duvet: () => number): Locate {
  const position = new Vector3();
  return (place) => {
    position.fromArray(locations[place]);
    if (place === 'blanket') position.z += pullDistance * duvet();
    const distance = position.distanceTo(camera.position);
    const pan = position.project(camera).x;
    return {
      pan: Math.min(0.79, Math.max(-0.79, pan)),
      gain: Math.min(1.14, Math.max(0.66, (3 / distance) ** 0.35)),
    };
  };
}

function loadTake(name: string, signal: AbortSignal) {
  const data = fetch(withBaseUrl('/assets/three-lights-out/' + name), { signal })
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .catch(() => null);
  return async (ctx: BaseAudioContext) => {
    const bytes = await data;
    if (!bytes || signal.aborted) return null;
    return ctx.decodeAudioData(bytes).catch(() => null);
  };
}
export function prepareHoliday(id: Holiday, signal: AbortSignal) {
  return loadTake(id + '.flac', signal);
}

export function prepareBedroomAudio(signal: AbortSignal) {
  const preload = (name: string) => loadTake(name, signal);
  const sounds = preload('bedroom.flac');
  const rewards = preload('rewards.flac');
  const score = preload('one-more-scroll.mp3');
  const room = preload('after-hours.mp3');
  return async (ctx: BaseAudioContext, bank: Bank = {}) => {
    // A slow score download must not hold back the first punch.
    await Promise.all([
      sounds(ctx).then((buffer) => {
        bank.effects = buffer;
      }),
      rewards(ctx).then((buffer) => {
        bank.rewards = buffer;
      }),
      score(ctx).then((buffer) => {
        bank.music = buffer;
      }),
      room(ctx).then((buffer) => {
        bank.ambience = buffer;
      }),
    ]);
    return bank;
  };
}

// Chromium can open the default device asynchronously. Its ordinary constructor
// can otherwise block a pointer event for over 100 ms on macOS.
function prepareOutput() {
  const AudioCtor = window.AudioContext;
  if (!AudioCtor || !('setSinkId' in AudioCtor.prototype)) return;
  let silent: AudioContext | undefined;
  try {
    const options = { sampleRate: 48000, sinkId: { type: 'none' } };
    silent = new AudioCtor(options);
    const output = silent as AudioContext & { setSinkId(id: string): Promise<void> };
    return output.setSinkId('').then(
      () => output,
      () => {
        void output.close();
        return null;
      },
    );
  } catch {
    void silent?.close();
  }
}

export function createBedroomAudio(locate: Locate) {
  const request = new AbortController();
  const decode = prepareBedroomAudio(request.signal);
  const listeners = new Set<() => void>();
  let context: AudioContext | null = null;
  const prepared = prepareOutput()?.then((output) => {
    if (request.signal.aborted) void output?.close();
    else context = output;
  });
  let opening: Promise<boolean> | undefined;
  let mix: ReturnType<typeof createBedroomMix> | undefined;
  let muted = false;
  let paused = false;

  const bank: Bank = {};
  let season:
    | { id: Holiday; request: AbortController; decode: ReturnType<typeof prepareHoliday> }
    | undefined;
  function decodeHoliday() {
    if (!season || !context || !mix) return;
    const current = season;
    void current.decode(context).then((buffer) => {
      if (!current.request.signal.aborted) bank.holiday = buffer;
    });
  }

  async function connect() {
    try {
      if (!context && prepared) await prepared;
      if (request.signal.aborted || muted) return false;
      context ??= createAudioContext();
      if (!context || !(await startAudioContext(context)) || request.signal.aborted) return false;
      if (muted) return false;
      if (!mix) {
        mix = createBedroomMix(context, bank, locate);
        void decode(context, bank);
        decodeHoliday();
      }
      return true;
    } catch {
      return false;
    }
  }

  async function unlock() {
    if (request.signal.aborted || muted || navigator.userActivation?.hasBeenActive === false)
      return false;
    opening ??= connect().finally(() => {
      opening = undefined;
    });
    return opening;
  }

  function setMuted(value: boolean) {
    if (request.signal.aborted || value === muted) return;
    muted = value;
    if (muted) mix?.quiet();
    else void unlock();
    for (const listener of listeners) listener();
  }

  const soundscape: SoundscapeLike = {
    get muted() {
      return muted;
    },
    get ready() {
      return !!mix && context?.state === 'running';
    },
    unlock,
    setMuted,
    toggleMute: () => {
      setMuted(!muted);
      return muted;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  return {
    soundscape,
    advance(clock: Bedtime, dt: number, levels: Levels) {
      if (mix && !paused && !muted && context?.state === 'running') mix.advance(clock, dt, levels);
      else clock.advance(dt);
    },
    setHoliday(id?: Holiday) {
      if (season?.id === id) return;
      season?.request.abort();
      season = undefined;
      bank.holiday = null;
      if (id) {
        const controller = new AbortController();
        season = { id, request: controller, decode: prepareHoliday(id, controller.signal) };
        decodeHoliday();
      }
    },
    accent(beat: Beat, combo: Combo) {
      if (!paused && !muted && context?.state === 'running') mix?.accent(beat, combo);
    },
    reset: () => mix?.quiet(true),
    pause(value: boolean) {
      if (value && !paused) mix?.quiet();
      paused = value;
    },
    dispose() {
      request.abort();
      season?.request.abort();
      mix?.quiet();
      mix = undefined;
      listeners.clear();
      if (context) void context.close();
    },
  };
}
