import { samplingGrid } from './relief';
import type { Job, Reply, Result } from './pigment.worker';

interface Source {
  work: { width: number; height: number };
  canvas: HTMLCanvasElement;
  signal: AbortSignal;
  url: (file: string) => string;
}

// Keep the packed CPU data for a return visit, never a renderer or a scene.
const recent = new WeakMap<HTMLCanvasElement, Map<string, Result>>();
const cacheBytes = 48 * 1024 * 1024;
const bytes = (value: Result) =>
  value.points.byteLength +
  value.ends.byteLength +
  value.regions.byteLength +
  value.subject.byteLength;

function reconstruct(job: Job, signal: AbortSignal): Promise<Result> {
  const task = new Worker(new URL('./pigment.worker.ts', import.meta.url), { type: 'module' });
  let cancel: () => void;
  return new Promise<Result>((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    task.addEventListener('error', reject);
    task.addEventListener('messageerror', reject);
    task.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
      if (!data || typeof data !== 'object') reject(new Error('Invalid worker response'));
      else if ('error' in data) reject(new Error(data.error));
      else resolve(data);
    });
    task.postMessage(job, { transfer: [] });
  }).finally(() => {
    signal.removeEventListener('abort', cancel);
    task.terminate();
  });
}

export async function loadPigment(
  { work, url, signal, canvas }: Source,
  planes: 2 | 3,
  budget = 1_100_000,
): Promise<Result> {
  signal.throwIfAborted();
  const { width, height } = work;
  const painting = url('painting.png'),
    relief = url('relief.bin');
  const grid = samplingGrid(width, height, budget);
  const key = JSON.stringify([painting, relief, width, height, planes, grid]);
  const cache = recent.get(canvas) ?? new Map<string, Result>();
  recent.set(canvas, cache);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const batch = await reconstruct({ painting, relief, width, height, grid, planes }, signal);
  signal.throwIfAborted();
  if (bytes(batch) <= cacheBytes) {
    cache.set(key, batch);
    let used = 0;
    for (const value of cache.values()) used += bytes(value);
    for (const [id, value] of cache) {
      if (used <= cacheBytes) break;
      cache.delete(id);
      used -= bytes(value);
    }
  }
  return batch;
}
