import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';

const views = [
  {
    title: 'Bedside',
    target: [0.347, 0.384, 0.143],
    yaw: 0.465,
    pitch: 0.271,
    radius: 1.992,
    fit: 1.357,
  },
  {
    title: 'Diorama',
    target: [0.01, 0.236, 0.344],
    yaw: 0.524,
    pitch: 0.498,
    radius: 7.1,
    fit: 1.12,
  },
  {
    title: 'Pillow',
    target: [0.006, 0.475, 0.119],
    yaw: 0.205,
    pitch: 0.256,
    radius: 1.53,
    fit: 0.987,
  },
  {
    title: 'Clockwork',
    target: [0.664, 0.414, 0.077],
    yaw: 0.564,
    pitch: 0.526,
    radius: 1.55,
    fit: 1.062,
  },
  {
    title: 'Overhead',
    target: [0.241, 0.208, 0.274],
    yaw: 0.012,
    pitch: 1.353,
    radius: 3.423,
    fit: 1.133,
  },
];
export const cameraMenu = views.map(({ title }, i) => ({
  title,
  number: i + 1,
  shortcut: String(i + 1),
  detail: i > 1,
}));

const { clamp } = THREE.MathUtils;
const { sin, cos } = Math;

export function createCamera(
  ctx: ThreeWebGPUContext,
  tap: (timeStamp: number) => void,
  onView: (index: number | null) => void,
  duvet: () => number,
  decorated: () => boolean,
) {
  const { camera, canvas, disposables } = ctx;
  const aim = new THREE.Vector3();
  let yaw = 0,
    pitch = 0,
    radius = 0;
  let shot: number | null = null;
  let framing = views[0]!;
  function place() {
    const pulled = framing === views[0] ? duvet() : 0;
    const distance = radius * 1.525 * (1 + 0.144 * pulled);
    aim.fromArray(framing.target);
    // The top toolbar takes up a larger share of a phone held sideways.
    const headroom =
      framing === views[0] || framing === views[2]
        ? (1 - THREE.MathUtils.smoothstep(ctx.getSize().height, 320, 700)) *
          THREE.MathUtils.smoothstep(camera.aspect, 1.05, 1.6)
        : 0;
    aim.y += 0.086 * headroom;
    const festive = decorated() && (framing === views[0] || framing === views[3]);
    if (framing === views[2])
      aim.x += 0.056 * (1 - THREE.MathUtils.smoothstep(camera.aspect, 0.78, 1.27));
    if (framing === views[4]) aim.z += 0.083 * duvet();
    if (framing === views[0]) {
      const portrait = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.68, 1.52);
      aim.x -= 0.023 * portrait + 0.031 * pulled;
      aim.y -= 0.068 * portrait + 0.074 * pulled;
    }
    const allowance = festive ? (framing === views[0] ? 0.216 : 0.115) : 0;
    if (festive)
      aim.x +=
        0.083 *
        (1 -
          THREE.MathUtils.smoothstep(camera.aspect, framing.fit - 0.12, framing.fit + allowance));
    // Fit the smaller dimension without pushing the miniature beyond the far clipping plane.
    const scale = Math.max(1 + 0.202 * headroom, (framing.fit + allowance) / camera.aspect);
    camera.fov = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(20.625 / 2)) * scale),
    );
    camera.position.set(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
    camera.position.multiplyScalar(distance).add(aim);
    camera.lookAt(aim);
    camera.updateProjectionMatrix();
  }
  function select(n: number) {
    const view = views[n - 1];
    if (!view) return;
    yaw = view.yaw;
    pitch = view.pitch;
    radius = view.radius;
    framing = view;
    shot = n;
    onView(n);
    place();
  }
  function orbit(dx: number, dy: number, zoom: number) {
    if (shot !== null) onView(null);
    shot = null;
    yaw -= dx * 0.006;
    pitch = clamp(pitch + dy * 0.005, 0.064, 1.546);
    radius = clamp(radius * zoom, 0.76, 8.54);
    place();
  }

  const fingers = new Map<number, THREE.Vector2>();
  let start = 0;
  let moving = false;
  function separation() {
    const [a, b] = fingers.values();
    return a && b ? Math.max(1, a.distanceTo(b)) : 1;
  }
  disposables.listen(canvas, 'pointerdown', (e) => {
    if (e.button !== 0) return;
    if (!fingers.size) start = e.timeStamp;
    moving = !!fingers.size;
    fingers.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
    if (canvas.hasPointerCapture(e.pointerId) || e.isTrusted) canvas.setPointerCapture(e.pointerId);
  });
  disposables.listen(canvas, 'pointermove', (e) => {
    const p = fingers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (!moving && Math.hypot(dx, dy) < 7) return;
    moving = true;
    const oldSpan = separation();
    p.set(e.clientX, e.clientY);
    if (fingers.size > 1) orbit(0, 0, oldSpan / separation());
    else orbit(dx, dy, 1);
  });
  disposables.listen(canvas, 'pointerup', (e) => {
    const p = fingers.get(e.pointerId);
    if (!p) return;
    fingers.delete(e.pointerId);
    if (!moving && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 7 && e.timeStamp - start < 400)
      tap(e.timeStamp);
  });
  for (const event of ['pointercancel', 'lostpointercapture'] as const) {
    disposables.listen(canvas, event, (e) => fingers.delete(e.pointerId));
  }
  disposables.listen(window, 'blur', () => fingers.clear());
  disposables.listen(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault();
      orbit(0, 0, Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 0.045 : 0.0012), -0.42, 0.42)));
    },
    { passive: false },
  );
  disposables.listen(window, 'keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (
      e.target instanceof HTMLElement &&
      e.target.closest('input,textarea,select,[contenteditable=true],[role="slider"]')
    )
      return;
    if (e.key === 'Enter' && !(e.target instanceof HTMLElement && e.target.closest('button,a')))
      tap(e.timeStamp);
    else if (/^[1-5]$/.test(e.key)) select(Number(e.key));
  });

  select(1);
  const requested = Number(new URLSearchParams(window.location.search).get('shot'));
  if (requested) select(requested);
  return {
    place,
    select,
    focalDistance: () => camera.position.distanceTo(aim),
    read: () => ({ shot, position: camera.position.toArray(), target: aim.toArray() }),
  };
}
