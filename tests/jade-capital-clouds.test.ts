import { expect, it } from 'vitest';
import { ClampToEdgeWrapping, RepeatWrapping } from 'three/webgpu';
import { cloudForm, weather } from '@scenes/three-jade-capital/cloud-form';

it('continues the sea through both horizontal seams without reversing the light', () => {
  const volume = cloudForm('sea');
  expect([volume.wrapS, volume.wrapT, volume.wrapR]).toEqual([
    RepeatWrapping,
    ClampToEdgeWrapping,
    RepeatWrapping,
  ]);
  const { data, width, height, depth } = volume.image;
  const density = (i: number) => Math.max(0, data![i]! / 127.5 - 1) * 0.84;
  // The seam spans one voxel, just like an interior step in the signed distance field.
  for (const [size, stride, axis] of [
    [width, 1, 0],
    [depth, width * height, 2],
  ] as const) {
    let jump = 0;
    const last = (size - 1) * stride;
    for (let i = 0; i < width * height * depth; i += size * stride) {
      for (let j = i; j < i + stride; j++) {
        jump = Math.max(jump, Math.abs(density(j) - density(j + last)));
      }
    }
    expect(jump).toBeGreaterThan(0);
    expect(jump).toBeLessThan(weather.sea.extent[axis] / size + 1 / 127.5);
  }
  volume.dispose();
});

it('keeps the two bank profiles separate within the same volume', () => {
  const volume = cloudForm('cumulus');
  expect(volume.wrapR).toBe(ClampToEdgeWrapping);
  const { data, width, height, depth } = volume.image;
  const plane = width * height;
  const split = (plane * depth) / 2;
  expect(data!.subarray(split - plane, split + plane).every((v) => v < 128)).toBe(true);
  function center(first: number) {
    let count = 0,
      moment = 0;
    for (let i = first; i < first + split; i++) {
      if (data![i]! < 128) continue;
      count++;
      moment += i % width;
    }
    expect(count).toBeGreaterThan(0);
    return moment / count;
  }
  expect(Math.abs(center(0) - center(split))).toBeGreaterThan(width * 0.03);
  volume.dispose();
});
