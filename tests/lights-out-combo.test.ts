import { describe, expect, it } from 'vitest';
import {
  Bedtime,
  CONTACT,
  END,
  MIN_PUNCH,
  PILLOW,
  PUNCH,
  REBOUND,
  type Beat,
} from '@scenes/three-lights-out/clock';
import { Combo, milestone } from '@scenes/three-lights-out/combo';
import { createRecords, tally } from '@scenes/three-lights-out/records';
import {
  calendarMode,
  holidayAt,
  type Holiday,
  type Occasion,
} from '@scenes/three-lights-out/holidays';

function run(occasion: Occasion | null = null) {
  const records = createRecords();
  let combo = new Combo(records);
  const hits: number[] = [];
  const emit = (beat: Beat) => {
    combo.accept(beat, occasion);
    if (beat.type === 'hit' && beat.interactive) hits.push(beat.at);
  };
  return {
    get combo() {
      return combo;
    },
    clock: new Bedtime(emit),
    records,
    hits,
    reset() {
      combo = new Combo(records);
      this.clock = new Bedtime(emit);
    },
  };
}

describe('Lights Out player records', () => {
  it('does not award automatic punches, paused frames or filmed takes', () => {
    const { clock, combo, records } = run();
    clock.advance(END * 30);
    expect(combo.count).toBe(0);
    for (let i = 0; i < 33; i++) {
      clock.tap(false);
      clock.advance(0.1);
    }
    expect(combo.count).toBeGreaterThan(3);
    expect(records.read()).toMatchObject({ totalHits: 0, bestCombo: 0 });
    clock.tap();
    clock.advance(0);
    expect(records.read().totalHits).toBe(0);
    clock.advance(0.97);
    expect(records.read()).toMatchObject({ totalHits: 1, bestCombo: 1 });
  });
  it('stores three quick taps through the windup and reveals only at contact number three', () => {
    const { clock, combo, records, hits } = run();
    for (let i = 0; i < 3; i++) {
      clock.tap();
      clock.advance(0.1);
    }
    expect(clock.strikes).toBe(0);
    const third =
      PUNCH / 3.85 + 2 * MIN_PUNCH + ((CONTACT - PUNCH) * MIN_PUNCH) / (REBOUND - PUNCH);
    clock.advance(third - clock.elapsed - 0.0001);
    expect(clock.strikes).toBe(3);
    expect(combo.count).toBe(2);
    expect(combo.surpriseAt).toBe(-Infinity);
    clock.advance(0.0002);
    expect(combo.surpriseAt).toBeCloseTo(third, 7);
    expect(hits).toHaveLength(3);
    expect(records.read()).toMatchObject({ totalHits: 3, bestCombo: 3 });
    clock.advance(0.94);
    expect(combo.count).toBe(0);
    expect(combo.result).toBe(3);
  });
  it('keeps distinct pointer releases within one slow frame without queuing an endless flurry', () => {
    const { clock, combo, records } = run();
    for (const release of [13, 63, 63, 118, 180, 232, 274, 340]) clock.tap(true, release);
    clock.advance(4);
    expect(combo.result).toBe(5);
    expect(records.read().totalHits).toBe(5);
  });
  it('counts the fifth tap while the fourth stroke is waiting for the glove to return', () => {
    const { clock, combo, hits } = run();
    for (const frame of [48, 61, 78, 130, 162]) {
      clock.advance(frame / 60 - clock.elapsed);
      clock.tap();
    }
    clock.advance(3);
    expect(hits).toHaveLength(5);
    expect(combo.result).toBe(5);
    expect(combo.surpriseAt).toBe(hits[2]);
    expect(combo.lastCelebration).toBe(hits[4]);
  });
  it('starts the orbit at five and refreshes it only at the next celebration', () => {
    const { combo } = run();
    let last = -Infinity;
    for (let n = 1; n <= 201; n++) {
      combo.accept({ type: 'hit', at: n, player: true, interactive: true });
      if ([5, 10, 25, 100, 200].includes(n)) last = n;
      expect(combo.lastCelebration).toBe(last);
    }
  });
  it('does not backfill missed taps or repeat the holiday cue during a long combo', () => {
    const { clock, combo, hits, records } = run();
    for (let i = 0; i < 950; i++) {
      clock.tap();
      clock.advance(0.05);
      expect(clock.time).toBeLessThanOrEqual(REBOUND);
    }
    expect(combo.count).toBeGreaterThanOrEqual(100);
    const stoppedAt = combo.count;
    clock.advance(1.6);
    expect(combo.result).toBeLessThanOrEqual(stoppedAt + 1);
    expect(combo.result).toBeGreaterThanOrEqual(stoppedAt);
    expect(combo.surpriseAt).toBe(hits[2]);
    expect(combo.lastCelebration).toBe(hits[99]);
    expect(records.read()).toMatchObject({ totalHits: hits.length, bestCombo: hits.length });
    for (let i = 1; i < hits.length; i++)
      expect(hits[i]! - hits[i - 1]!).toBeGreaterThanOrEqual(MIN_PUNCH - 1e-7);
    expect(Array.from({ length: 201 }, (_, i) => i).filter(milestone)).toEqual([
      5, 10, 25, 100, 200,
    ]);
  });
  it('keeps a last-second rescue in the same combo until the pillow is actually touched', () => {
    const play = run();
    const { clock, combo, records } = play;
    clock.tap();
    clock.advance(PUNCH / 3.85 + PILLOW - PUNCH - 0.002);
    expect(combo.count).toBe(1);
    clock.tap();
    clock.advance(0.47);
    expect(combo.count).toBe(2);
    expect(combo.brokeRecord).toBe(true);
    clock.advance(1.42);
    expect(combo.result).toBe(2);
    play.reset();
    expect(play.combo.count).toBe(0);
    expect(play.combo.result).toBe(0);
    expect(records.read()).toMatchObject({ totalHits: 2, bestCombo: 2 });
    play.clock.tap();
    play.clock.advance(0.4);
    play.clock.tap();
    play.clock.advance(1);
    expect(play.combo.count).toBe(2);
    expect(play.combo.brokeRecord).toBe(false);
    expect(records.read()).toMatchObject({ totalHits: 4, bestCombo: 2 });
  });
  it('preserves first play and record times when a shorter run follows', () => {
    const previous = { totalHits: 71, bestCombo: 15, firstPlayedAt: 12, bestComboAt: 50 };
    expect(tally(previous, 11, 72)).toEqual({ ...previous, totalHits: 72 });
    expect(tally(previous, 16, 72)).toEqual({
      ...previous,
      totalHits: 72,
      bestCombo: 16,
      bestComboAt: 72,
    });
  });
  it('counts the same hits across coarse and fine frame boundaries', () => {
    function simulate(step: number) {
      const { clock, hits } = run();
      for (let i = 0; i < 21; i++) {
        if (i !== 0 && i !== 9) clock.tap();
        let left = i === 9 ? 0.66 : 0.301;
        while (left > 1e-8) {
          clock.advance(Math.min(left, step));
          left -= step;
        }
      }
      clock.advance(END);
      return hits.map((t) => Number(t.toFixed(5)));
    }
    expect(simulate(0.7)).toEqual(simulate(1 / 120));
  });
});

const occasions: [Holiday, number, number, number][] = [
  ['christmas', 2026, 12, 25],
  ['new-year', 2027, 1, 1],
  ['spring', 2026, 2, 17],
  ['spring', 2027, 2, 6],
  ['spring', 2028, 1, 26],
  ['spring', 2034, 2, 19],
  ['spring', 2040, 2, 12],
];
describe('Lights Out local holiday windows', () => {
  it.each(occasions)('celebrates the third hit on all four days of %s in %i', (id, y, m, d) => {
    for (let offset = -4; offset <= 1; offset++) {
      const current = holidayAt(new Date(y, m - 1, d + offset));
      const { clock, combo, hits } = run(current);
      for (let i = 0; i < 3; i++) {
        clock.tap();
        clock.advance(0.1);
      }
      clock.advance(1.28);
      expect(combo.count).toBe(2);
      expect(combo.sinceSurprise(clock.elapsed, current)).toBeNull();
      clock.advance(0.26);
      expect(combo.count).toBe(3);
      if (offset < -3 || offset > 0) {
        expect(combo.sinceSurprise(clock.elapsed, current)).toBeNull();
        continue;
      }
      expect(current?.id).toBe(id);
      expect(combo.sinceSurprise(clock.elapsed, current)).toBeCloseTo(clock.elapsed - hits[2]!);
      clock.advance(0.9);
      expect(combo.result).toBe(3);
      expect(combo.sinceSurprise(clock.elapsed, current)).toBeCloseTo(clock.elapsed - hits[2]!);
      expect(combo.sinceSurprise(clock.elapsed, null)).toBeNull();
      expect(combo.sinceSurprise(clock.elapsed, holidayAt(new Date(), 'spring'))).toBeNull();
    }
  });

  it.each(occasions)('%s in %i uses exactly four local calendar days', (id, y, m, d) => {
    expect(holidayAt(new Date(y, m - 1, d - 4, 23, 59, 59, 999))).toBeNull();
    for (let daysUntil = 3; daysUntil >= 0; daysUntil--) {
      for (const h of [0, 23])
        expect(holidayAt(new Date(y, m - 1, d - daysUntil, h, h ? 59 : 0))).toEqual({
          id,
          daysUntil,
          year: y,
        });
    }
    expect(holidayAt(new Date(y, m - 1, d + 1, 0))).toBeNull();
  });
  it('restricts manual previews to known holidays and keeps the correct year across December', () => {
    const day = new Date(2026, 11, 24, 10);
    for (const input of [null, '', 'auto', 'spring.js', '../spring', 'constructor'])
      expect(calendarMode(input)).toBe('auto');
    expect(holidayAt(day, 'off')).toBeNull();
    expect(holidayAt(day, calendarMode('new-year'))).toEqual({
      id: 'new-year',
      daysUntil: 0,
      year: 2027,
    });
    expect(holidayAt(day, 'christmas')).toMatchObject({ daysUntil: 0 });
    expect(holidayAt(day)).toMatchObject({ daysUntil: 1 });
    expect(holidayAt(new Date(2026, 8, 21))).toBeNull();
  });
});
