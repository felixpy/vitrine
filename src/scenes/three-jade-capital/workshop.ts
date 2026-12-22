import * as THREE from 'three/webgpu';
import type { Part } from './parts';
import type { Detail } from './roofs';
import type { loadShade } from './shade';

export interface GeometryPacket {
  name: Part;
  level: Detail;
  progress: number;
  position: THREE.TypedArray;
  inlay: THREE.TypedArray;
  normal: THREE.TypedArray;
  uv: THREE.TypedArray;
  index: THREE.TypedArray;
}
export type Stonework = (name: Part, level: Detail) => THREE.BufferGeometry;

export async function workshop(
  signal: AbortSignal,
  visibility: ReturnType<typeof loadShade>,
  progress: (value: number) => void,
): Promise<Stonework | undefined> {
  if (typeof Worker === 'undefined') return;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./masonry.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return;
  }
  const shapes = new Map<string, THREE.BufferGeometry>();
  const create: Stonework = (name, level) => {
    const key = name + '-' + level;
    const shape = shapes.get(key);
    if (!shape) throw new Error('Missing building geometry for ' + key);
    return shape;
  };
  let abort: () => void = () => {};
  try {
    return await new Promise<Stonework | undefined>((resolve, reject) => {
      abort = () => resolve(undefined);
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort, { once: true });
      worker.addEventListener('error', (e) =>
        reject(new Error(e.message || 'Architecture worker failed')),
      );
      worker.addEventListener('messageerror', () =>
        reject(new Error('Could not transfer the building geometry')),
      );
      worker.addEventListener('message', ({ data }: MessageEvent<GeometryPacket | null>) => {
        if (!data) {
          resolve(create);
          return;
        }
        const g = new THREE.BufferGeometry();
        g.setIndex(new THREE.BufferAttribute(data.index, 1));
        g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 4, true));
        g.setAttribute('inlay', new THREE.BufferAttribute(data.inlay, 4, true));
        g.setAttribute('uv', new THREE.BufferAttribute(data.uv, 2, true));
        shapes.set(data.name + '-' + data.level, g);
        if (data.level > 0) {
          progress(data.progress);
        }
      });
      visibility
        .then(({ data, masonry }) => {
          if (signal.aborted) return;
          worker.postMessage(masonry, [data]);
          masonry.clear();
        })
        .catch(reject);
    });
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
