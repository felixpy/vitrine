import { OPENING_HITS, type Beat } from './clock';
import type { Occasion } from './holidays';
import type { Records } from './records';

export const surpriseHit = 3;
export const tiers = { orbit: OPENING_HITS, dizzy: 10, fiveStars: 25, crown: 100 } as const;

export class Combo {
  count = 0;
  result = 0;
  lastHit = -Infinity;
  lastCelebration = -Infinity;
  surpriseAt = -Infinity;
  landed = -Infinity;
  brokeRecord = false;
  previousBest = 0;
  private player = false;
  private occasion: Occasion | null = null;
  private readonly records: Pick<Records, 'hit' | 'read'>;

  constructor(records: Pick<Records, 'hit' | 'read'>) {
    this.records = records;
  }

  // A preview switch must not replay the last third hit in the new room.
  sinceSurprise(now: number, occasion: Occasion | null) {
    return occasion && occasion === this.occasion ? now - this.surpriseAt : null;
  }

  accept(event: Beat, occasion: Occasion | null = null) {
    if (event.type === 'pillow') {
      this.result = this.count;
      this.count = 0;
      this.landed = event.at;
    }
    if (event.type !== 'hit' || !event.interactive) return;
    if (!this.count || event.player !== this.player) {
      this.count = 0;
      this.player = event.player;
      this.lastCelebration = -Infinity;
      this.surpriseAt = -Infinity;
      this.occasion = null;
      this.previousBest = this.records.read().bestCombo;
      this.brokeRecord = false;
      this.result = 0;
      this.landed = -Infinity;
    }
    this.count++;
    this.lastHit = event.at;
    if (!this.brokeRecord && this.count >= 2 && this.count > this.previousBest) {
      this.brokeRecord = true;
    }
    if (this.count === surpriseHit) {
      this.surpriseAt = event.at;
      this.occasion = occasion;
    }
    if (milestone(this.count)) this.lastCelebration = event.at;
    if (event.player) this.records.hit(this.count);
  }
}

export function milestone(count: number) {
  return (
    count === tiers.orbit ||
    count === tiers.dizzy ||
    count === tiers.fiveStars ||
    (count >= tiers.crown && count % tiers.crown === 0)
  );
}
