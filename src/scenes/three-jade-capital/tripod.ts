import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { MathUtils, Vector2, Vector3 } from 'three/webgpu';
import type { Point } from './layout';
import type { Options } from './options';

const radians = MathUtils.degToRad;

export function tripod(
  { camera, canvas, disposables }: ThreeWebGPUContext,
  options: Options,
  manual: () => void,
  step: (delta: number) => void,
) {
  const original = new Vector3();
  const limit = new Vector2();
  const low = new Vector2();
  const focus = new Vector3();
  const offset = new Vector2();
  const target = new Vector2();
  const start = new Vector2();
  let yaw = 0,
    pitch = 0,
    range = 1;
  let active = -1;
  let dragging = false;
  let enabled = true;
  let lastDrag = -Infinity;

  const cursor = canvas.style.cursor;
  function release() {
    const id = active;
    active = -1;
    dragging = false;
    if (id !== -1 && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
    canvas.style.cursor = enabled ? 'grab' : cursor;
  }

  function reset(aim: Point, turn?: readonly [number, number]) {
    enabled = !!turn;
    if (turn) {
      limit.set(radians(turn[0]), radians(turn[1]));
      low.copy(limit).negate();
    }
    release();
    lastDrag = -Infinity;
    offset.set(0, 0);
    target.set(0, 0);
    original.fromArray(aim);
    const d = focus.copy(original).sub(camera.position);
    range = d.length();
    yaw = Math.atan2(d.x, -d.z);
    pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    focus.copy(original);
  }

  function drag(e: PointerEvent) {
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (!dragging) {
      if (dx * dx + dy * dy < 16) return;
      dragging = true;
      manual();
    }
    const k = radians(camera.fov) / Math.max(300, canvas.clientHeight);
    target.set(target.x + dx * k, target.y - dy * k).clamp(low, limit);
    // Reverse immediately at the stop, even if the pointer overshot it.
    start.set(e.clientX, e.clientY);
    lastDrag = e.timeStamp;
  }

  disposables.listen(canvas, 'pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || !enabled) {
      release();
      return;
    }
    active = e.pointerId;
    start.set(e.clientX, e.clientY);
    canvas.setPointerCapture(active);
    if (e.pointerType === 'mouse') canvas.style.cursor = 'grabbing';
  });
  disposables.listen(canvas, 'pointermove', (e) => {
    if (active !== e.pointerId || !e.isPrimary || e.pointerType !== 'mouse') return;
    if (e.buttons & 1) drag(e);
    else release();
  });
  disposables.listen(canvas, 'pointerup', (e) => {
    if (e.pointerId !== active) return;
    if (e.pointerType === 'mouse') {
      if (e.button === 0) drag(e);
      release();
      return;
    }
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    release();
    if (Math.abs(dx) > Math.max(36, 1.4 * Math.abs(dy))) step(dx < 0 ? 1 : -1);
  });
  disposables.listen(canvas, 'dblclick', (e) => {
    if (enabled && e.timeStamp - lastDrag > 350) step(1);
  });
  for (const event of ['pointercancel', 'lostpointercapture'] as const)
    disposables.listen(canvas, event, (e) => {
      if (active === e.pointerId) release();
    });
  disposables.listen(window, 'blur', release);
  disposables.add(() => {
    release();
    canvas.style.cursor = cursor;
  });

  function update(dt: number) {
    if (options.sequence) target.set(0, 0);
    if (offset.equals(target) || dt <= 0) return false;
    offset.copy(target);
    if (offset.x === 0 && offset.y === 0) focus.copy(original);
    else {
      const h = yaw + offset.x,
        v = pitch + offset.y;
      const ground = range * Math.cos(v);
      focus
        .set(ground * Math.sin(h), range * Math.sin(v), -ground * Math.cos(h))
        .add(camera.position);
    }
    camera.lookAt(focus);
    camera.updateMatrixWorld(true);
    return true;
  }
  return { reset, update, focus };
}
