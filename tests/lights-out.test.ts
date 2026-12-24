import { alarmTime, clockDisplay } from '@scenes/three-lights-out/alarm';
import { createScore } from '@scenes/three-lights-out/score';
import {
  Bedtime,
  END,
  MIN_PUNCH,
  PILLOW,
  PUNCH,
  REBOUND,
  RELEASE,
  SLEEP,
} from '@scenes/three-lights-out/clock';
import { describe, expect, it } from 'vitest';

function playUntil(time: number) {
  const clock = new Bedtime();
  clock.advance(time);
  return clock;
}

describe('Lights Out', () => {
  it('drops the phone once, settles onto the pillow and returns to the opening pose unaided', () => {
    const clock = new Bedtime();
    for (let round = 1; round <= 10; round++) {
      expect(clock.time).toBeCloseTo(0);
      expect(clock.strikes).toBe(0);
      expect(clock.drop).toBeLessThan(0);
      clock.advance(PUNCH);
      expect(clock.strikes).toBe(1);
      expect(clock.drop).toBeCloseTo(0);
      clock.advance(PILLOW - PUNCH);
      expect(clock.time).toBeCloseTo(PILLOW);
      expect(clock.extension).toBe(0);
      clock.advance(SLEEP - PILLOW);
      expect(clock.strikes).toBe(1);
      expect(clock.drop).toBeCloseTo(SLEEP - PUNCH);
      clock.advance(END - SLEEP);
      expect(clock.elapsed).toBeCloseTo(END * round);
    }
  });

  it('keeps the character upright with a single advancing drop clock across a flurry', () => {
    const clock = playUntil(PUNCH);
    for (let i = 1; i <= 120; i++) {
      clock.tap();
      clock.advance(0.1);
      expect(clock.time).toBeLessThanOrEqual(REBOUND);
      expect(clock.drop).toBeCloseTo(0.1 * i);
    }
    expect(clock.strikes).toBeGreaterThan(20);
  });

  it('brings the first punch forward on a single tap without scheduling a second punch', () => {
    const clock = new Bedtime();
    clock.tap();
    clock.advance(PUNCH / 2);
    expect(clock.strikes).toBe(1);
    clock.advance(PUNCH / 2);
    expect(clock.strikes).toBe(1);
    expect(clock.time).toBeGreaterThan(PILLOW);
  });

  it('increases cadence with tap rate while preserving contact and retraction on each punch', () => {
    const sample = (intervalMs: number) => {
      const clock = playUntil(PUNCH);
      const hits: number[] = [];
      let retracted = true;
      for (let ms = 0; ms < 10_000; ms += 5) {
        if (ms % intervalMs === 0) clock.tap();
        clock.advance(0.005);
        if (clock.extension === 0) retracted = true;
        if (retracted && clock.extension >= 1) {
          hits.push(ms);
          retracted = false;
        }
      }
      expect([clock.strikes, clock.strikes - 1]).toContain(hits.length);
      return hits;
    };
    const slow = sample(700);
    const medium = sample(350);
    const rapid = sample(50);
    expect(slow.length).toBeGreaterThan(10);
    expect(medium.length).toBeGreaterThan(slow.length);
    expect(rapid.length).toBeGreaterThan(medium.length);
    expect(MIN_PUNCH).toBeCloseTo(0.45);
    for (const [index, hit] of rapid.entries()) {
      if (index) expect(hit - rapid[index - 1]!).toBeGreaterThanOrEqual(450);
    }
  });

  it('holds the upright pose for 800 ms after the last tap without replaying excess taps', () => {
    const clock = playUntil(REBOUND);
    for (let i = 0; i < 100; i++) clock.tap();
    clock.advance(0.799);
    expect(clock.strikes).toBe(2);
    expect(clock.time).toBeCloseTo(REBOUND);
    clock.advance(0.002);
    expect(clock.time).toBeGreaterThan(REBOUND);
    clock.advance(PILLOW - REBOUND);
    expect(clock.strikes).toBe(2);
    expect(clock.time).toBeGreaterThan(PILLOW);
  });

  it('accepts a rescue tap right before pillow contact without resetting the phone', () => {
    const clock = playUntil(PILLOW - 0.01);
    const drop = clock.drop;
    clock.tap();
    clock.advance(1 / 60);
    expect(clock.time).toBeLessThan(PILLOW - 0.01);
    expect(clock.time).toBeGreaterThan(REBOUND);
    clock.advance(0.25);
    expect(clock.strikes).toBe(2);
    expect(clock.time).toBeLessThan(REBOUND);
    expect(clock.drop).toBeCloseTo(drop + 0.25 + 1 / 60);
  });

  it('accelerates the next round from sleep without striking the sleeping character', () => {
    const clock = playUntil(SLEEP);
    clock.tap();
    clock.advance(0.1);
    expect(clock.time).toBeGreaterThan(SLEEP + 0.1);
    expect(clock.extension).toBe(0);
    while (clock.elapsed < END && clock.time >= SLEEP) clock.advance(0.05);
    expect(clock.strikes).toBe(0);
    expect(clock.drop).toBeLessThan(0);
    clock.advance(PUNCH / 2);
    expect(clock.strikes).toBe(1);
  });

  it('keeps a pending tap through paused redraws and splits long frames at transitions', () => {
    const single = playUntil(REBOUND);
    const stepped = playUntil(REBOUND);
    single.tap();
    stepped.tap();
    for (const delta of [0, -1, Infinity, NaN]) single.advance(delta);
    expect(single.time).toBe(REBOUND);
    expect(single.strikes).toBe(1);
    expect(single.sinceTap).toBe(0);
    single.advance(RELEASE + 0.1);
    for (let i = 0; i < 54; i++) stepped.advance(1 / 60);
    expect(single.strikes).toBe(2);
    expect(single.strikes).toBe(stepped.strikes);
    expect(single.time).toBeCloseTo(stepped.time);
    expect(single.drop).toBeCloseTo(stepped.drop);
  });
});

describe('Lights Out clock and foley', () => {
  it.each([
    [21, 59, '02:17'],
    [22, 0, '22:00'],
    [23, 59, '23:59'],
    [0, 0, '00:00'],
    [4, 59, '04:59'],
    [5, 0, '02:17'],
    [13, 45, '02:17'],
  ] as const)('displays the right bedside time at %i:%i locally', (hour, minute, expected) => {
    expect(alarmTime(new Date(2026, 8, 17, hour, minute))).toBe(expected);
  });

  it('keeps the LED time on throughout a flurry, fall and docking until the sleep mask is down', () => {
    const clock = new Bedtime();
    for (let i = 0; i < 100; i++) {
      clock.tap();
      clock.advance(0.074);
      expect(clockDisplay(clock.time, '23:59')).toBe('23:59');
    }
    for (const t of [PUNCH, REBOUND, PILLOW, 4.4, 4.96, 5.645])
      expect(clockDisplay(t, '00:00')).toBe('00:00');
    expect(clockDisplay(SLEEP, '00:00')).toBe('sleep');
    expect(clockDisplay(7.59, '00:01')).toBe('00:01');
  });

  it('uses a fixed display for recordings and local time for a fresh scene', () => {
    expect(alarmTime(null)).toBe('02:17');
    expect(new Bedtime().liveClock).toBe(true);
  });

  it('plays one hit per full stroke and just one phone landing in a flurry', () => {
    const clock = new Bedtime();
    const events: string[] = [];
    const sound = createScore((_, name) => events.push(name));
    for (let i = 0; i < 120; i++) {
      clock.tap();
      clock.advance(0.05, sound);
      clock.advance(0, sound);
    }
    clock.advance(0.95, sound);
    clock.tap();
    clock.advance(1.4, sound);
    expect(clock.strikes).toBeGreaterThan(10);
    expect(events.filter((n) => n === 'punch')).toHaveLength(clock.strikes);
    expect(events.filter((n) => n === 'phone')).toHaveLength(1);
  });

  it('keeps the soundtrack aligned across low frame rates, resets and loop cuts', () => {
    const render = (step: number) => {
      const clock = new Bedtime();
      const track: string[] = [];
      const emit = createScore((at, name) => track.push(at.toFixed(4) + ' ' + name));
      for (let t = 0; t < END * 2 - 1e-6; t += step) clock.advance(step, emit);
      return track;
    };
    const track = render(1 / 60);
    expect(track.filter((cue) => cue.endsWith('punch'))).toEqual(['2.6860 punch', '12.4860 punch']);
    expect(render(0.1)).toEqual(track);
    expect(render(2 * END)).toEqual(track);
  });
});
