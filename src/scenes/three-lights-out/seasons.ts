import { disposeObject3D } from '@engine/three/dispose';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import type { Group } from 'three/webgpu';
import type { Bedtime } from './clock';
import type { Combo } from './combo';
import type { createGreeting } from './seasons/greeting';
import {
  calendarMode,
  holidayAt,
  type CalendarMode,
  type Holiday,
  type Occasion,
} from './holidays';

export interface Decoration {
  root: Group;
  update: (time: number, sinceHit: number, sinceSurprise: number, wall: boolean) => void;
}

const load = {
  christmas: () => import('./seasons/christmas'),
  'new-year': () => import('./seasons/new-year'),
  spring: () => import('./seasons/spring'),
};

export function createSeasons(
  { scene, camera, container }: ThreeWebGPUContext,
  setSound: (id?: Holiday) => void,
) {
  const initial = calendarMode(new URLSearchParams(location.search).get('holiday'));
  let mode: CalendarMode = initial;
  let current: Occasion | null = null;
  let decor: Decoration | undefined;
  let greeting: ReturnType<typeof createGreeting> | undefined;
  let pending = Promise.resolve();

  function clear() {
    greeting?.dispose();
    greeting = undefined;
    if (!decor) return;
    decor.root.removeFromParent();
    disposeObject3D(decor.root);
    decor = undefined;
  }
  function refresh() {
    const next = holidayAt(new Date(), mode);
    if (
      next?.id === current?.id &&
      next?.daysUntil === current?.daysUntil &&
      next?.year === current?.year
    )
      return pending;
    current = next;
    setSound(next?.id);
    clear();
    if (!next) return (pending = Promise.resolve());
    // A slow download can finish after a different preview was chosen or the scene closed.
    pending = Promise.all([load[next.id](), import('./seasons/greeting')])
      .then(([{ decorate }, { createGreeting }]) => {
        if (next !== current) return;
        decor = decorate(next);
        greeting = createGreeting(container, next.id);
        scene.add(decor.root);
      })
      .catch(() => {
        if (next !== current) return;
        clear();
        current = null;
        setSound();
      });
    return pending;
  }
  void refresh();
  return {
    select(value: string | null = initial) {
      mode = calendarMode(value);
      return refresh();
    },
    refresh,
    active: () => !!current,
    read: () => current,
    update(clock: Bedtime, combo: Combo) {
      const age = combo.sinceSurprise(clock.elapsed, current) ?? Infinity;
      decor?.update(clock.elapsed, clock.elapsed - combo.lastHit, age, camera.position.z > -0.625);
      greeting?.update(age, camera);
    },
    dispose() {
      current = null;
      clear();
    },
  };
}
