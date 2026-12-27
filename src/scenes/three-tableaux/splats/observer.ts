import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { Vector2 } from 'three/webgpu';
import type { exposePigments } from './exposure';
import type { Status } from '../stage';
import { maxTravel } from './view';

export const layers = [
  'Painting',
  'Original',
  'Depth',
  'Normals',
  'Motion',
  'Point cloud',
] as const;
export type Layer = (typeof layers)[number];
type Detail = { x: number; y: number; zoom: number };
type Point = { x: number; y: number };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function observer(
  ctx: ThreeWebGPUContext,
  plate: ReturnType<typeof exposePigments>,
  notify: (value: Status) => void,
  travel: (delta: number) => void,
  touch: (x: number, y: number, hit: boolean) => boolean,
  detail?: Detail,
  trackAt?: (t: number) => Detail,
) {
  const { canvas, disposables } = ctx;
  const { lens, scope, frame, impacts, turn } = plate;
  const quiet = window.matchMedia('(prefers-reduced-motion: reduce)');
  const target = new Vector2(),
    head = new Vector2(),
    pan = new Vector2();
  let zoom = 1,
    rotation = 0.59,
    pitch = 0,
    view: Layer = 'Painting';
  let sent = false;
  const send = () => notify({ view, zoomed: zoom > 1.001 });
  const zoomAt = (next: number, x = 0, y = 0) => {
    next = clamp(next, 1, 4.6);
    const limit = 510 - 510 / next;
    const shift = 1 / next - 1 / zoom;
    pan.set(clamp(pan.x + x * shift, -limit, limit), clamp(pan.y + y * shift, -limit, limit));
    zoom = next;
    const zoomed = zoom > 1.001;
    if (sent !== zoomed) {
      sent = zoomed;
      send();
    }
  };
  const frameAt = (scale: number, x: number, y: number) => {
    zoomAt(scale);
    const limit = 510 - 510 / zoom;
    pan.set(clamp(512 - x, -limit, limit), clamp(512 - y, -limit, limit));
  };
  const atDetail = (p: Vector2) => {
    return (
      detail &&
      view === 'Painting' &&
      zoom === 1 &&
      Math.hypot(p.x / lens.z + 512 - detail.x, p.y / lens.z + 512 - detail.y) < 34
    );
  };
  const toggleZoom = (at?: Vector2) => {
    if (zoom > 1.001) return zoomAt(1);
    if (detail && view === 'Painting' && (!at || atDetail(at))) {
      frameAt(detail.zoom, detail.x, detail.y);
    } else zoomAt(1.88, at?.x, at?.y);
  };
  const setView = (next: Layer) => {
    if (!layers.includes(next)) return;
    if ((next === 'Point cloud') !== (view === 'Point cloud')) zoomAt(1);
    view = next;
    scope.z = layers.indexOf(view);
    send();
  };
  const reset = () => {
    rotation = 0.59;
    pitch = 0;
    turn.set(0, 0);
    zoomAt(1);
    target.set(0, 0);
    head.set(0, 0);
    frame.w = 0;
    lens.set(0, 0, 1, 0);
    scope.x = scope.y = 0;
    impacts.multiplyScalar(0);
    setView('Painting');
  };

  function update(dt: number) {
    const t = frame.w;
    const track = quiet.matches ? undefined : trackAt?.(t);
    const stereo = view !== 'Original' && view !== 'Point cloud';
    const ease = dt > 0 && !quiet.matches ? 1 - Math.exp(-dt * 13) : 1;
    const returning = !fingers.size && dt > 0 && !quiet.matches;
    head.lerp(target, returning ? 1 - Math.exp(-dt * 7) : ease);
    lens.x = stereo ? clamp(head.x + (track?.x ?? 0), -maxTravel.x, maxTravel.x) : 0;
    lens.y = stereo ? clamp(head.y + (track?.y ?? 0), -maxTravel.y, maxTravel.y) : 0;
    const direction = view === 'Point cloud' ? 1 : -1;
    turn.x = clamp(turn.x + direction * (dt > 0 && !quiet.matches ? dt * 1.36 : 1), 0, 1);
    const swing = turn.x * turn.x * (3 - 2 * turn.x);
    lens.w = (rotation + 0.082 * Math.sin(0.39 * t)) * swing;
    turn.y = pitch;
    // Interpolate in projected pixels so a detail near the lower frame
    // never dips out of sight as the zoom and translation settle.
    const next = (stereo ? (track?.zoom ?? (trackAt ? 1.021 : 1)) : 1) * zoom;
    const z = lens.z + (next - lens.z) * ease;
    scope.x = (scope.x * lens.z * (1 - ease) + pan.x * next * ease) / z;
    scope.y = (scope.y * lens.z * (1 - ease) + pan.y * next * ease) / z;
    lens.z = z;
  }

  const locate = (point: Point) => {
    const rect = canvas.getBoundingClientRect();
    return new Vector2(
      ((point.x - rect.left) / rect.width - 0.5) * 1024,
      ((point.y - rect.top) / rect.height - 0.5) * 1024,
    );
  };
  const hitTest = (p: Vector2, hit: boolean) => {
    if (view !== 'Painting') return false;
    const y = 512 + p.y / lens.z - scope.y;
    return touch(512 + p.x / lens.z - scope.x, y, hit);
  };

  const fingers = new Map<number, Vector2>();
  const cursor = canvas.style.cursor;
  canvas.style.cursor = 'zoom-in';
  disposables.add(() => {
    canvas.style.cursor = cursor;
    for (const id of fingers.keys()) {
      if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
    }
  });
  const origin = new Vector2();
  let startX = 0,
    startY = 0,
    dist = 0,
    pinch = false,
    dragged = false,
    startTime = 0;
  function distance() {
    const [a, b] = fingers.values();
    return a && b ? Math.max(1, a.distanceTo(b)) : 0;
  }
  disposables.listen(canvas, 'pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const p = locate(e);
    fingers.set(e.pointerId, p);
    if (fingers.size === 1) {
      origin.copy(p);
      pinch = dragged = false;
      startX = e.x;
      startY = e.y;
      startTime = e.timeStamp;
    } else {
      target.set(0, 0);
      dist = distance();
      pinch = true;
    }
    canvas.style.cursor = 'grabbing';
  });
  disposables.listen(canvas, 'pointermove', (e) => {
    const p = locate(e),
      before = fingers.get(e.pointerId);
    if (!before) {
      if (e.pointerType === 'mouse') {
        canvas.style.cursor =
          !atDetail(p) && hitTest(p, false)
            ? 'pointer'
            : zoom > 1 || view === 'Point cloud'
              ? 'grab'
              : 'zoom-in';
      }
      return;
    }
    if (!pinch && !dragged) {
      if (Math.hypot(e.x - startX, e.y - startY) < 4) return;
      dragged = true;
    }
    fingers.set(e.pointerId, p);
    if (fingers.size > 1) {
      const next = distance();
      const [a, b] = fingers.values();
      zoomAt((zoom * next) / dist, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      dist = next;
      return;
    }
    const dx = p.x - before.x,
      dy = p.y - before.y;
    if (zoom > 1) {
      pan.x += dx / zoom;
      pan.y += dy / zoom;
      zoomAt(zoom);
    } else if (view === 'Point cloud') {
      rotation = clamp(rotation + dx * 0.0039, -1.21, 1.21);
      pitch = clamp(pitch - dy * 0.0028, -0.52, 0.52);
    } else if (!pinch) {
      target.set(
        clamp((p.x - origin.x) * 0.094, -30, 30),
        clamp((p.y - origin.y) * 0.062, -19, 19),
      );
    }
  });
  const release = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) return;
    target.set(0, 0);
    canvas.style.cursor = zoom > 1 ? 'grab' : 'zoom-in';
    if (pinch || e.type !== 'pointerup') return;
    const dx = e.x - startX,
      dy = e.y - startY,
      elapsed = e.timeStamp - startTime;
    if (
      e.pointerType === 'touch' &&
      zoom === 1 &&
      view !== 'Point cloud' &&
      Math.abs(dx) > 54 &&
      Math.abs(dx) > Math.abs(dy) * 1.5 &&
      elapsed < 540
    ) {
      travel(dx < 0 ? 1 : -1);
    } else if (!dragged && Math.hypot(dx, dy) < 6 && elapsed < 450) {
      const p = locate(e);
      if (atDetail(p) || !hitTest(p, true)) toggleZoom(p);
    }
  };
  disposables.listen(canvas, 'pointerup', release);
  disposables.listen(canvas, 'pointercancel', release);
  disposables.listen(canvas, 'lostpointercapture', release);
  disposables.listen(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault();
      const p = locate(e);
      zoomAt(zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.009 : 0.0016)), p.x, p.y);
    },
    { passive: false },
  );
  return { update, reset, zoomAt, frameAt, toggleZoom, setView, view: () => view };
}
