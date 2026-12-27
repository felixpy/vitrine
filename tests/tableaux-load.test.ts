import { loadPigment } from '@scenes/three-tableaux/splats/load';
import type { Job, Result } from '@scenes/three-tableaux/splats/pigment.worker';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const controller = new AbortController();
  const canvas = {} as HTMLCanvasElement;
  const ctx = (id: string) => ({
    work: { width: 1024, height: 1024 },
    canvas,
    signal: controller.signal,
    url: (file: string) => id + '/' + file,
  });
  const queue: Task[] = [];
  class Task extends EventTarget {
    terminate = vi.fn();
    postMessage(job: Job) {
      queue.push(this);
      if (job.painting.startsWith('throw/')) throw new Error('post failed');
    }
    answer(data: Result | { error: string }) {
      this.dispatchEvent(new MessageEvent('message', { data }));
    }
  }
  vi.stubGlobal('Worker', Task);
  const load = (id: string, budget?: number, surface = canvas) =>
    loadPigment({ ...ctx(id), canvas: surface }, 3, budget);
  return { load, controller, queue };
}

it('terminates failed or cancelled reconstructions without poisoning the next visit', async () => {
  const { load, controller, queue } = fixture();
  await expect(load('throw')).rejects.toThrow('post failed');
  for (const type of ['messageerror', 'error']) {
    const loading = load('garden');
    const event = new Event(type);
    queue.at(-1)!.dispatchEvent(event);
    await expect(loading).rejects.toBe(event);
  }
  const invalid = load('garden');
  queue.at(-1)!.answer({ error: 'invalid relief' });
  await expect(invalid).rejects.toThrow('invalid relief');
  const pending = load('garden');
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
  await expect(load('garden')).rejects.toBe(controller.signal.reason);
  expect(queue).toHaveLength(5);
  for (const job of queue) expect(job.terminate).toHaveBeenCalledOnce();
});

it('retains recent results per canvas and sample grid within a byte budget', async () => {
  const { load, queue } = fixture();
  const points = new Uint32Array(4 * 1_048_576);
  const fetch = async (id: string, budget?: number, canvas?: HTMLCanvasElement) => {
    const before = queue.length;
    const task = load(id, budget, canvas);
    expect(queue).toHaveLength(before + 1);
    const batch: Result = {
      width: 1024,
      height: 1024,
      count: 1_048_576,
      points,
      subject: new Uint32Array(),
      ends: new Uint32Array(512),
      regions: new Uint8Array(1_048_576),
    };
    queue.at(-1)!.answer(batch);
    expect(await task).toBe(batch);
    return batch;
  };
  const first = await fetch('A');
  await fetch('B');
  expect(await load('A')).toBe(first);
  await fetch('C');
  expect(await load('A')).toBe(first);
  await fetch('B');
  await fetch('B', 262144);
  await fetch('B', 262144, {} as HTMLCanvasElement);
  for (const job of queue) expect(job.terminate).toHaveBeenCalledOnce();
});
