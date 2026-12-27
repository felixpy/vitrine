import { decodeRelief, sampleRelief } from './relief';
import { scatter, type Pigments } from './pigment';

export interface Job {
  painting: string;
  relief: string;
  width: number;
  height: number;
  grid: { width: number; height: number };
  planes: 2 | 3;
}

export type Result = Pigments & { regions: Uint8Array };
export type Reply = Result | { error: string };

async function read(url: string) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok || !response.body) throw new Error('Could not load ' + url);
  return response;
}

async function readPixels({ painting, width, height, grid }: Job) {
  const image = await read(painting);
  const bitmap = await createImageBitmap(await image.blob());
  try {
    if (bitmap.width !== width || bitmap.height !== height)
      throw new Error('Unexpected source dimensions');
    const surface = new OffscreenCanvas(grid.width, grid.height);
    const ctx = surface.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not read the painting');
    if (grid.width !== width || grid.height !== height) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, grid.width, grid.height);
    return ctx.getImageData(0, 0, grid.width, grid.height).data;
  } finally {
    bitmap.close();
  }
}

self.addEventListener('message', async ({ data: job }: MessageEvent<Job>) => {
  try {
    const [colors, arrays] = await Promise.all([
      readPixels(job),
      read(job.relief).then((r) =>
        new Response(r.body!.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(),
      ),
    ]);
    const atlas = decodeRelief(new Uint8Array(arrays), job.width, job.height, job.planes);
    const sampled = sampleRelief(atlas, job.width, job.height, job.grid);
    const result = scatter(job.grid.width, job.grid.height, colors, sampled);
    const n = job.grid.width * job.grid.height;
    // Only the hit-test field needs to remain alive on the main thread.
    const regions = sampled.slice(n, 2 * n);
    self.postMessage({ ...result, regions } satisfies Reply, {
      transfer: [result.points.buffer, result.ends.buffer, result.subject.buffer, regions.buffer],
    });
  } catch (error) {
    self.postMessage({ error: String(error) } satisfies Reply, { transfer: [] });
  }
});
