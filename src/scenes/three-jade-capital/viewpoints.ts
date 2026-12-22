import { tripod } from './tripod';
import { computeResponsiveFov, type ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import type { Point } from './layout';
import { frameView, shotKey, shots } from './framing';
import type { Options } from './options';

export const holdSeconds = 10;

export function viewpoints(
  ctx: ThreeWebGPUContext,
  options: Options,
  changed: () => void,
  cut: (view: number | null) => void,
) {
  const { camera, disposables } = ctx;
  const pan = tripod(ctx, options, stop, (delta) => setShot(relative(delta)));
  let shot = 0;
  let elapsed = 0;
  let angle = 55;
  let custom = false;
  function project() {
    camera.fov = computeResponsiveFov(angle, camera.aspect);
    camera.updateProjectionMatrix();
  }
  function compose(eye: Point, focus: Point, fov: number, n: number) {
    shot = n;
    angle = fov;
    camera.position.fromArray(eye);
    camera.up.set(0, 1, 0);
    camera.lookAt(...focus);
    project();
    camera.updateMatrixWorld(true);
    pan.reset(focus, custom ? undefined : shots[n - 1]?.turn);
    cut(custom ? null : shot);
  }
  function show(index: number) {
    const frame = frameView(index, camera.aspect);
    if (!frame) return false;
    custom = false;
    compose(frame.eye, frame.aim, frame.fov, index);
    return true;
  }
  function stop() {
    elapsed = 0;
    if (!options.sequence) return;
    options.sequence = false;
    changed();
  }
  function setShot(index: number) {
    if (!Number.isInteger(index) || index < 1 || index > shots.length) return false;
    stop();
    return show(index);
  }
  // The director and local capture tools can still inspect arbitrary static compositions.
  function setCamera(eye: Point, focus: Point, fov = 55, index = 0) {
    if (
      !Array.isArray(eye) ||
      !Array.isArray(focus) ||
      eye.length !== 3 ||
      focus.length !== 3 ||
      ![...eye, ...focus, fov].every(Number.isFinite) ||
      eye.every((x, i) => x === focus[i])
    )
      return false;
    stop();
    custom = true;
    compose(eye, focus, Math.max(15, Math.min(110, fov)), index);
    return true;
  }
  function relative(delta: number) {
    return ((Math.max(1, shot) - 1 + delta + shots.length) % shots.length) + 1;
  }
  function update(dt: number) {
    const turned = pan.update(dt);
    if (!options.sequence) {
      elapsed = 0;
      return turned;
    }
    elapsed += dt;
    if (elapsed >= holdSeconds) {
      show(relative(Math.floor(elapsed / holdSeconds)));
      elapsed %= holdSeconds;
      return false;
    }
    return turned;
  }
  let aspect = camera.aspect;
  function resize() {
    if (camera.aspect === aspect) {
      // The viewport restores its default lens even on a pixel-budget change.
      project();
      return;
    }
    aspect = camera.aspect;
    if (custom) compose(camera.position.toArray(), pan.focus.toArray(), angle, shot);
    else show(shot);
  }

  disposables.listen(
    window,
    'keydown',
    (e) => {
      if (
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(
          'input,textarea,select,[contenteditable=true],[role=slider],[role=menu],[role=listbox]',
        )
      )
        return;
      if (e.code === 'KeyT') {
        options.sequence = !options.sequence;
        elapsed = 0;
        changed();
      } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        setShot(relative(e.code === 'ArrowRight' ? 1 : -1));
      } else {
        const key = /^(?:Digit|Numpad|Key)([A-Z0-9])$/.exec(e.code)?.[1];
        if (!key || !setShot(shots.findIndex((_, i) => shotKey(i) === key) + 1)) return;
      }
      e.preventDefault();
    },
    { capture: true },
  );

  return {
    update,
    resize,
    setShot,
    setCamera,
    getCamera: () => ({
      eye: camera.position.toArray(),
      aim: pan.focus.toArray(),
      fov: camera.fov,
      shot,
    }),
  };
}
