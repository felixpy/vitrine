import { float, mix, smoothstep, texture, vec2 } from 'three/tsl';
import type * as THREE from 'three/webgpu';

type ShadowSample = {
  shadowCoord: THREE.Node<'vec3'>;
  depthTexture: THREE.DepthTexture;
  shadow: THREE.DirectionalLightShadow;
};

// The camera stands still, so a per-pixel random rotation never converges.
// Group consecutive pairs of the moving tent under a hardware bilinear
// depth comparison. A 5×5 footprint then costs nine lookups.
function tent(kernel: number[]) {
  const sum = kernel.reduce((a, b) => a + b, 0);
  function axis(pixel: THREE.Node<'float'>) {
    const phase = pixel.fract();
    const base = pixel.floor().add(0.5 - (kernel.length - 1) * 0.5);
    const weight = (i: number) =>
      phase.mul((kernel[i - 1] ?? 0) - (kernel[i] ?? 0)).add(kernel[i] ?? 0);
    const terms = [];
    for (let i = 0; i < kernel.length; i += 2) {
      const b = weight(i + 1);
      const total = weight(i).add(b);
      terms.push({ position: base.add(i).add(b.div(total)), weight: total.div(sum) });
    }
    return terms;
  }
  return ({ depthTexture, shadowCoord, shadow }: ShadowSample) => {
    const size = vec2(shadow.mapSize);
    const pixel = shadowCoord.xy.mul(size).sub(0.5);
    const horizontal = axis(pixel.x);
    const vertical = axis(pixel.y);
    let value: THREE.Node<'float'> = float(0);
    for (const y of vertical) {
      for (const x of horizontal) {
        const uv = vec2(x.position, y.position).div(size);
        const visible = texture(depthTexture, uv).compare(shadowCoord.z).r;
        value = value.add(visible.mul(x.weight).mul(y.weight));
      }
    }
    // Reversed depth lets receivers beyond the far plane test as fully shadowed.
    const extent = shadowCoord.sub(0.5).abs();
    const rim = extent.x.max(extent.y).max(extent.z);
    return mix(value, 1, smoothstep(0.354, 0.498, rim));
  };
}

export const sunPenumbra = tent([1, 3, 4, 3, 1]);
export const edgePenumbra = tent([1, 2, 1]);
