export const REACH = 0.9;
export const PUNCH = 2.58;
export const CONTACT = PUNCH + 0.106;
export const REBOUND = 3.14;
export const PILLOW = 3.58;
export const SLEEP = 6.02;
export const WAKE = 7;
export const END = 9.8;
export const MIN_PUNCH = 0.45;
export const RELEASE = 0.8;
export const OPENING_HITS = 5;

export function smooth(start: number, end: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

export function pulse(start: number, peak: number, end: number, t: number) {
  return smooth(start, peak, t) * (1 - smooth(peak, end, t));
}

export type Beat =
  | { type: 'hit'; at: number; interactive: boolean; player: boolean }
  | { type: 'pillow' | 'loop'; at: number };

// Film time stalls at the upright pose. The independent drop clock runs only once per round.
export class Bedtime {
  time = 0;
  elapsed = 0;
  strikes = 0;
  liveClock = true;
  sinceTap = Infinity;
  drop = -1;
  private interactive = false;
  private player = false;
  private readonly pending: boolean[] = [];
  private lastInput?: number;
  private played = 0;
  private readonly onBeat?: (event: Beat) => void;

  constructor(onBeat?: (event: Beat) => void) {
    this.onBeat = onBeat;
  }

  private duration = REBOUND - PUNCH;
  private backingUp = false;
  private fastForward = false;

  tap(player = true, timeStamp?: number) {
    const gap = this.sinceTap;
    // A slow render can deliver multiple distinct releases before the next frame.
    const newRelease = timeStamp !== undefined && timeStamp !== this.lastInput;
    this.lastInput = timeStamp;
    // Keep the opening taps through the first star orbit, then buffer only the next stroke.
    const capacity = Math.max(1, OPENING_HITS - this.played);
    if (!this.pending.length || ((gap > 0 || newRelease) && this.pending.length < capacity))
      this.pending.push(player);
    else if (player) this.pending[this.pending.length - 1] = true;
    this.sinceTap = 0;
    this.duration = MIN_PUNCH + (REBOUND - PUNCH - MIN_PUNCH) * smooth(0.12, RELEASE, gap);
    if (this.time < PUNCH || this.time >= PILLOW) {
      this.fastForward = true;
      return;
    }
    if (this.time > REBOUND) this.backingUp = true;
  }

  private strike() {
    this.time = PUNCH;
    if (!this.strikes) this.drop = 0;
    this.strikes++;
    this.interactive = this.pending.length > 0;
    this.player = this.pending.shift() ?? false;
    if (this.interactive) this.played++;
    this.fastForward = false;
    this.backingUp = false;
  }

  advance(delta: number, onSegment?: (clock: Bedtime, dt: number, speed: number) => void) {
    // Split at each cut so a slow frame cannot shorten the next punch or skip a tap.
    if (!Number.isFinite(delta) || delta <= 0) return;
    let left = delta;
    const tick = (dt: number) => {
      this.sinceTap += dt;
      this.elapsed += dt;
      if (this.strikes) this.drop += dt;
      return dt;
    };
    while (left > 1e-9) {
      if (this.backingUp) {
        const dt = Math.min(left, (this.time - REBOUND) / 3);
        this.time -= dt * 3;
        left -= tick(dt);
        if (this.time <= REBOUND + 1e-9) this.strike();
        continue;
      }
      if (this.time === REBOUND) {
        if (this.pending.length) {
          this.strike();
          continue;
        }
        if (this.sinceTap < RELEASE - 1e-9) {
          left -= tick(Math.min(left, RELEASE - this.sinceTap));
          continue;
        }
      }

      const boxing = this.time >= PUNCH && this.time < REBOUND;
      const target = this.time < PUNCH ? PUNCH : boxing ? REBOUND : END;
      const speed = boxing ? (REBOUND - PUNCH) / this.duration : this.fastForward ? 3.85 : 1;
      const dt = Math.min(left, (target - this.time) / speed);
      onSegment?.(this, dt, speed);
      const next = this.time + dt * speed;
      if (this.time < CONTACT && next >= CONTACT) {
        this.onBeat?.({
          type: 'hit',
          at: this.elapsed + (CONTACT - this.time) / speed,
          interactive: this.interactive,
          player: this.player,
        });
      }
      if (this.time < PILLOW && next >= PILLOW) {
        this.played = 0;
        this.onBeat?.({ type: 'pillow', at: this.elapsed + (PILLOW - this.time) / speed });
      }
      left -= tick(dt);
      this.time = next;
      if (this.time < target - 1e-9) continue;
      this.time = target;
      if (target === PUNCH) this.strike();
      if (target === END) {
        this.time = 0;
        this.onBeat?.({ type: 'loop', at: this.elapsed });
        this.drop = -1;
        this.strikes = 0;
        if (!this.fastForward) this.duration = REBOUND - PUNCH;
      }
    }
  }

  get stroke() {
    const p = (this.time - PUNCH) / (REBOUND - PUNCH);
    // Hold the compressed pose for 32–39 ms, then catch up before retraction.
    if (!this.interactive || p < 0.23 || p > 0.53) return p;
    return p <= 0.3 ? 0.23 : p - 0.07 * (1 - smooth(0.3, 0.53, p));
  }

  get extension() {
    const p = this.stroke;
    return smooth(0, 0.21, p) * (1 - smooth(0.55, 0.91, p)) + 0.15 * pulse(0.21, 0.34, 0.61, p);
  }
}
