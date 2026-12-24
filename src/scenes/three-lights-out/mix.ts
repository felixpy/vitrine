import { PUNCH, REBOUND, SLEEP, WAKE, type Beat, type Bedtime } from './clock';
import { milestone, tiers, type Combo } from './combo';
import { accents, foley, type Sound } from './foley';
import { createScore, type Place } from './score';

export const mixDefaults = { music: 0.68, effects: 0.9, ambience: 0.56 };
export type Levels = typeof mixDefaults;
export type Bank = Partial<Record<keyof Levels | 'rewards' | 'holiday', AudioBuffer | null>>;
export type Locate = (place: Place) => { pan: number; gain: number };

const impacts = ['punch', 'knock', 'pop', 'thud', 'whump'] as const;

const awake = { music: 1, cutoff: 19000 };
const boxing = { music: 0.62, cutoff: 9200 };
const sleeping = { music: 0.42, cutoff: 950 };

export function mixState(time: number) {
  if (time >= PUNCH - 0.18 && time <= REBOUND) return boxing;
  if (time >= SLEEP - 0.43 && time <= WAKE + 0.36) return sleeping;
  return awake;
}

export function createBedroomMix(ctx: BaseAudioContext, bank: Bank, locate: Locate) {
  const gate = ctx.createGain();
  const bus = ctx.createDynamicsCompressor();
  bus.threshold.value = -11;
  bus.knee.value = 8;
  bus.ratio.value = 5;
  bus.attack.value = 0.002;
  bus.release.value = 0.118;
  bus.connect(gate).connect(ctx.destination);
  const music = ctx.createGain();
  const tone = ctx.createBiquadFilter();
  tone.Q.value = -3;
  music.connect(tone).connect(bus);
  const ambience = ctx.createGain();
  ambience.connect(bus);
  const effects = ctx.createGain();
  effects.connect(bus);

  // Short, dark first reflections from the wall and bedside table belong only to objects in the room.
  const wall = ctx.createBiquadFilter();
  wall.frequency.value = 3900;
  effects.connect(wall);
  function reflection(delay: number, pan: number, volume: number) {
    const tap = ctx.createDelay(0.05);
    tap.delayTime.value = delay;
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    wall.connect(tap).connect(side).connect(gain).connect(bus);
  }
  reflection(0.012, -0.56, 0.133);
  reflection(0.027, 0.63, 0.086);

  const active = new Set<AudioBufferSourceNode>();
  const targets = new Map<AudioParam, number>();
  const looping = new Set<AudioBuffer>();
  let running = false;
  let origin = 0;
  let impact = 0;

  function voice(buffer: AudioBuffer, nodes: AudioNode[]) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    active.add(source);
    source.addEventListener(
      'ended',
      () => {
        active.delete(source);
        source.disconnect();
        for (const node of nodes) node.disconnect();
      },
      { once: true },
    );
    return source;
  }

  function loop(buffer: Bank['music'], channel: GainNode, now: number, elapsed: number) {
    if (!buffer || looping.has(buffer)) return;
    looping.add(buffer);
    const fade = ctx.createGain();
    const source = voice(buffer, [fade]);
    source.loop = true;
    fade.gain.setValueAtTime(0, now);
    fade.gain.linearRampToValueAtTime(1, now + (running ? 0.18 : 0.02));
    source.connect(fade).connect(channel);
    source.start(now, elapsed % buffer.duration);
  }

  function sample(
    buffer: AudioBuffer,
    [offset, duration]: readonly [number, number],
    at: number,
    volume: number,
    from: Place,
    rate: number,
    to?: Place,
  ) {
    const start = Math.max(ctx.currentTime, origin + at);
    const end = start + duration / rate;
    const panner = ctx.createStereoPanner();
    const gain = ctx.createGain();
    const voiceStart = locate(from);
    panner.pan.setValueAtTime(voiceStart.pan, start);
    gain.gain.setValueAtTime(volume * voiceStart.gain, start);
    if (to) {
      const target = locate(to);
      const arrive = start + (end - start) * 0.72;
      panner.pan.linearRampToValueAtTime(target.pan, arrive);
      gain.gain.linearRampToValueAtTime(volume * target.gain, arrive);
    }
    const source = voice(buffer, [gain, panner]);
    source.playbackRate.value = rate;
    source.connect(gain).connect(panner).connect(effects);
    source.start(start, offset);
    source.stop(end);
  }
  const score = createScore(
    (at: number, sound: Sound, volume: number, from: Place, rate: number, to?: Place) => {
      if (!bank.effects) return;
      const take = sound === 'punch' ? impacts[impact++ % impacts.length]! : sound;
      sample(bank.effects, foley[take], at, volume, from, rate, to);
    },
  );

  function accent(event: Beat, combo: Combo) {
    if (!running) return;
    if (event.type === 'pillow' && combo.result >= 2 && combo.brokeRecord && bank.rewards) {
      sample(bank.rewards, accents.twinkle, event.at + 0.14, 0.157, 'cheek', 1.02, 'pillow');
    }
    if (event.type !== 'hit' || !event.interactive) return;
    if (event.at === combo.surpriseAt && bank.holiday) {
      sample(bank.holiday, accents.flourish, event.at + 0.049, 0.248, 'dock', 1, 'arm');
    }
    if (!milestone(combo.count)) return;
    const take =
      combo.count === tiers.orbit
        ? accents.small
        : combo.count === tiers.dizzy
          ? accents.twinkle
          : accents.flourish;
    const pitch = combo.count >= tiers.crown ? 1.12 : combo.count === tiers.fiveStars ? 1.06 : 1;
    const themed = combo.count === tiers.orbit ? null : bank.holiday;
    if (themed) sample(themed, take, event.at + 0.046, 0.212, 'dock', pitch, 'arm');
    if (bank.rewards && (!themed || combo.count >= tiers.fiveStars)) {
      sample(bank.rewards, take, event.at + 0.083, themed ? 0.107 : 0.187, 'cheek', pitch);
    }
  }

  function steer(param: AudioParam, value: number, at: number, smoothing: number) {
    if (targets.get(param) === value) return;
    if (!running) param.setValueAtTime(value, at);
    else param.setTargetAtTime(value, at, value === 0 ? 0.008 : smoothing);
    targets.set(param, value);
  }

  function advance(clock: Bedtime, dt: number, levels: Levels, now = ctx.currentTime) {
    origin = now - clock.elapsed;
    if (!running) {
      gate.gain.cancelScheduledValues(now);
      gate.gain.setValueAtTime(0, now);
      gate.gain.linearRampToValueAtTime(1, now + 0.032);
    }
    loop(bank.music, music, now, clock.elapsed);
    loop(bank.ambience, ambience, now, clock.elapsed);
    const state = mixState(clock.time);
    steer(effects.gain, levels.effects, now, 0.018);
    steer(ambience.gain, 0.55 * levels.ambience, now, 0.075);
    steer(music.gain, 0.78 * levels.music * state.music, now, state.music < 1 ? 0.061 : 0.19);
    steer(tone.frequency, state.cutoff, now, 0.088);
    running = true;
    clock.advance(dt, score);
  }

  function quiet(reset = false) {
    if (reset) impact = 0;
    if (!running) return;
    running = false;
    targets.clear();
    looping.clear();
    const now = ctx.currentTime;
    gate.gain.cancelScheduledValues(now);
    gate.gain.setTargetAtTime(0, now, 0.004);
    for (const source of active) source.stop(now + 0.022);
    active.clear();
  }

  return { advance, quiet, accent };
}
