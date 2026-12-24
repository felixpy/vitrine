import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bedroomListener, createBedroomAudio } from '@scenes/three-lights-out/audio';
import { Bedtime, END, PILLOW, PUNCH, REBOUND, SLEEP, WAKE } from '@scenes/three-lights-out/clock';
import { accents, foley, type Sound } from '@scenes/three-lights-out/foley';
import { mixState } from '@scenes/three-lights-out/mix';
import { createScore } from '@scenes/three-lights-out/score';

describe('Lights Out audio startup', () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(AudioContext: unknown) {
    const request = vi.fn(
      async (_url: string, _options: RequestInit) => new Response(null, { status: 404 }),
    );
    const userActivation = { hasBeenActive: false };
    vi.stubGlobal('fetch', request);
    vi.stubGlobal('window', { AudioContext });
    vi.stubGlobal('navigator', { userActivation });
    const audio = createBedroomAudio(() => ({ pan: 0, gain: 1 }));
    return { audio, request, userActivation };
  }

  it('prefetches only the active occasion and cancels a stale download', () => {
    const { audio, request } = setup(undefined);
    expect(request).toHaveBeenCalledTimes(4);
    audio.setHoliday('christmas');
    audio.setHoliday('christmas');
    expect(request).toHaveBeenCalledTimes(5);
    expect(request.mock.lastCall?.[0]).toMatch(/\/christmas\.flac$/);
    const first = request.mock.lastCall?.[1].signal;
    audio.setHoliday('spring');
    expect(first?.aborted).toBe(true);
    expect(request.mock.lastCall?.[0]).toMatch(/\/spring\.flac$/);
    audio.dispose();
    for (const [, init] of request.mock.calls) expect(init.signal?.aborted).toBe(true);
  });

  it('shares an in-flight device switch and closes it if the scene exits', async () => {
    const connected = Promise.withResolvers<void>();
    const resume = vi.fn();
    const close = vi.fn();
    const switchDevice = vi.fn(() => connected.promise);
    class Context {
      state = 'suspended';
      resume = resume;
      close = close;
      setSinkId(id: string) {
        expect(id).toBe('');
        return switchDevice();
      }
    }
    const { audio, userActivation } = setup(Context);
    expect(switchDevice).toHaveBeenCalledOnce();
    expect(await audio.soundscape.unlock()).toBe(false);
    userActivation.hasBeenActive = true;
    const first = audio.soundscape.unlock();
    const second = audio.soundscape.unlock();
    audio.dispose();
    connected.resolve();
    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(switchDevice).toHaveBeenCalledOnce();
    expect(resume).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it('waits for a gesture on browsers without asynchronous output selection', async () => {
    const created = vi.fn();
    const { audio, userActivation } = setup(
      class {
        state = 'suspended';
        constructor() {
          created();
        }
        async resume() {}
        async close() {}
      },
    );
    expect(await audio.soundscape.unlock()).toBe(false);
    expect(created).not.toHaveBeenCalled();
    userActivation.hasBeenActive = true;
    await audio.soundscape.unlock();
    expect(created).toHaveBeenCalledOnce();
    audio.dispose();
  });
});

describe('Lights Out sound', () => {
  it.each([
    ['bedroom', 'aac146350d5f64a92f62c91cd7a833b0'],
    ['rewards', '44285b333b700ad48d9101561eed7fd2'],
    ['christmas', 'afd140f346ede0cfe6bc85cf15fba1f1'],
    ['new-year', '55aa708a0998a47a9264750039bad858'],
    ['spring', '4db6b31cd97670ba5315916893ec8378'],
  ])('keeps %s in the original mono PCM format with independent cue tails', (id, checksum) => {
    const data = readFileSync(
      new URL('../public/assets/three-lights-out/' + id + '.flac', import.meta.url),
    );
    expect(data.toString('ascii', 0, 4)).toBe('fLaC');
    // STREAMINFO describes the decoded PCM, including its checksum from the source WAV.
    const format = data.readUInt32BE(18);
    const rate = format >>> 12;
    expect([rate, ((format >> 9) & 7) + 1, ((format >> 4) & 31) + 1]).toEqual([48000, 1, 16]);
    const size = data.readUIntBE(21, 5) % 2 ** 36;
    expect(data.toString('hex', 26, 42)).toBe(checksum);
    let previous = 0;
    for (const [start, duration] of Object.values(id === 'bedroom' ? foley : accents)) {
      const first = Math.round(start * rate);
      const end = first + Math.round(duration * rate);
      expect(first).toBeGreaterThanOrEqual(previous);
      expect(end).toBeLessThanOrEqual(size);
      previous = end + Math.round(0.02 * rate);
    }
  });

  it('reserves the pillow impact for a completed fall even after a last-frame rescue', () => {
    const clock = new Bedtime();
    const events: Sound[] = [];
    const score = createScore((_, sound) => events.push(sound));
    clock.advance(PILLOW - 0.002, score);
    clock.tap();
    clock.advance(0.78, score);
    expect(clock.strikes).toBe(2);
    expect(events).not.toContain('pillow');
    expect(events).not.toContain('cushion');
    clock.advance(1.2, score);
    for (const name of ['cushion', 'pillow', 'phone']) {
      expect(events.filter((event) => event === name)).toHaveLength(1);
    }
  });

  it('keeps the spring sparse while alternating swishes on rapid punches', () => {
    const clock = new Bedtime();
    const events: Sound[] = [];
    const score = createScore((_, sound) => events.push(sound));
    for (let i = 0; i < 150; i++) {
      clock.tap();
      clock.advance(0.05, score);
    }
    clock.advance(0.76, score);
    const hits = events.filter((event) => event === 'punch');
    const springs = events.filter((event) => event === 'spring');
    const passes = events.filter((event) => event === 'whip' || event === 'launch');
    expect(hits.length).toBeGreaterThan(12);
    expect(springs.length).toBeLessThan(hits.length / 2);
    expect(passes).toHaveLength(hits.length);
    expect(new Set(passes).size).toBe(2);
    expect(events).not.toContain('pillow');
  });

  it('holds the music under the flurry, softens it for sleep and restores it on waking', () => {
    const awake = mixState(0);
    expect(mixState(PUNCH).music).toBeLessThan(awake.music);
    expect(mixState(REBOUND)).toEqual(mixState(PUNCH));
    expect(mixState(SLEEP).cutoff).toBeLessThan(awake.cutoff);
    expect(mixState(SLEEP).music).toBeLessThan(mixState(PUNCH).music);
    expect(mixState(WAKE + 0.6)).toEqual(awake);
    expect(mixState(END)).toEqual(awake);
  });

  it('moves the source of a strike with the camera and keeps the distant room quieter', () => {
    const camera = new PerspectiveCamera(27, 1.6, 0.085, 22);
    const locate = bedroomListener(camera, () => 0);
    const place = (z: number) => {
      camera.position.set(0.34, 0.52, z);
      camera.lookAt(0.34, 0.52, 0.13);
      camera.updateMatrixWorld();
    };
    place(3);
    const nearby = locate('dock');
    expect(nearby.pan).toBeGreaterThan(locate('cheek').pan);
    place(-3);
    expect(locate('dock').pan).toBeLessThan(locate('cheek').pan);
    place(10);
    expect(locate('dock').gain).toBeLessThan(nearby.gain);
  });
});
