# NPR & Stylized Rendering in TSL

Purpose: build crisp, expressive non-photorealistic (NPR) WebGPU scenes — cel-shaded floating
islands, ink/graphic monochrome illustrations, and painterly stylized worlds — while preserving
readable mass, grounded silhouettes, and flicker-free motion in Three.js r187.

Contents

1. Quantized toon diffuse ramps (`MeshToonNodeMaterial`)
2. Hue-shifted cel shading, stepped rim & shadow reception (`LightingModel`)
3. Outlines: `toonOutlinePass`, smooth-normal inverted hull, and screen-space edges
4. Posterization, cross-hatching, and tactile paper grain
5. Preserving mass, grounding, and anti-shimmer readability under NPR

All code imports from `three/webgpu`, `three/tsl`, and `three/addons/...` (verified against
`three@0.187.0`). Keep every `smoothstep(low, high, x)` strictly `low < high`, and drive any
animation from one shared `uElapsed = uniform(0)` (never built-in `time`).

## 1. Quantized toon diffuse ramps (`MeshToonNodeMaterial`)

`MeshToonNodeMaterial` works with standard Three.js lights, shadow maps, and `toonOutlinePass` out
of the box. Always set `NearestFilter` and `generateMipmaps = false` on the 1D `gradientMap` so
stepped bands never blur into gray mush:

```ts
import * as THREE from 'three/webgpu';

export function makeToonGradient(steps = [64, 155, 255]): THREE.DataTexture {
  const data = new Uint8Array(steps);
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const mat = new THREE.MeshToonNodeMaterial({
  color: '#4ea8de',
  gradientMap: makeToonGradient([72, 168, 255]),
});
```

## 2. Hue-shifted cel shading, stepped rim & shadow reception

Standard `MeshToonNodeMaterial` multiplies base color by grayscale irradiance, which makes bright
stylized shadows look muddy. Shift shadows toward cool sky hues (cobalt/violet) and highlights
toward warm sun gold using `fwidth` anti-aliased transitions.

### A. Shadow-receiving hue-shifted cel (`THREE.LightingModel` subclass — recommended)

Override `LightingModel.direct()` on a `MeshToonNodeMaterial` subclass. In Three.js r187,
`lightDirection` is in **view space** (dot with `normalView`), and `lightColor` **already carries
shadow-map attenuation**, so both the N·L terminator and cast shadows step cleanly into the cool
shadow tint with zero double-lighting:

```ts
import * as THREE from 'three/webgpu';
import {
  color,
  diffuseColor,
  dot,
  float,
  fwidth,
  luminance,
  max,
  mix,
  normalView,
  normalize,
  positionViewDirection,
  pow,
  smoothstep,
  uniform,
} from 'three/tsl';

class HueShiftedCelLightingModel extends THREE.LightingModel {
  constructor(
    private readonly shadowTint = color('#263859'),
    private readonly rimTint = color('#fff3c4'),
    private readonly keyLight?: THREE.Light,
    readonly uKeyIntensity = uniform(keyLight ? keyLight.intensity : 1.0),
  ) {
    super();
  }

  override direct({ lightDirection, lightColor, lightNode, reflectedLight }: any) {
    const n = normalize(normalView);
    const ndl = dot(n, lightDirection); // both in view space
    const fw = max(fwidth(ndl).mul(0.85), float(0.002));

    // Strictly low < high on every smoothstep (WGSL requirement)
    const termBand = smoothstep(float(-0.08).sub(fw), float(-0.08).add(fw), ndl);
    const isKey = this.keyLight
      ? lightNode?.light === this.keyLight
      : Boolean(lightNode?.light?.isDirectionalLight);

    if (isKey) {
      // Normalize by key-light intensity uniform so dim or moonlit keys never misclassify as shadow
      const normLum = luminance(lightColor).div(max(this.uKeyIntensity, float(1e-4)));
      const shadowVis = smoothstep(float(0.05), float(0.45), normLum);
      const lit = termBand.mul(shadowVis);

      // Apply shadowTint ONLY on the key light so multi-light scenes never stack shadow tints & grey out
      const shaded = mix(
        diffuseColor.rgb.mul(this.shadowTint),
        diffuseColor.rgb.mul(lightColor),
        lit,
      );

      // View-space Fresnel rim gated strictly to the lit & unshadowed key side
      const ndv = max(dot(n, normalize(positionViewDirection)), float(0));
      const rimRaw = pow(float(1).sub(ndv), float(3.2)).mul(lit);
      const rimFw = max(fwidth(rimRaw), float(0.01));
      const rim = smoothstep(float(0.45).sub(rimFw), float(0.45).add(rimFw), rimRaw);

      reflectedLight.directDiffuse.addAssign(shaded.add(this.rimTint.mul(rim.mul(0.35))));
    } else {
      // Fill & practical lights add stepped lit contribution only (no extra shadowTint accumulation)
      reflectedLight.directDiffuse.addAssign(diffuseColor.rgb.mul(lightColor).mul(termBand));
    }
  }

  override indirect(builder: any) {
    const { ambientOcclusion, irradiance, reflectedLight } = builder.context;
    reflectedLight.indirectDiffuse.addAssign(
      diffuseColor.rgb.mul(irradiance).mul(0.18).mul(ambientOcclusion),
    );
  }
}

export class HueShiftedCelMaterial extends THREE.MeshToonNodeMaterial {
  private readonly celModel: HueShiftedCelLightingModel;
  constructor(opts: {
    color: string;
    keyLight?: THREE.Light;
    shadowHex?: string;
    rimHex?: string;
  }) {
    super({ color: opts.color });
    this.celModel = new HueShiftedCelLightingModel(
      color(opts.shadowHex ?? '#263859'),
      color(opts.rimHex ?? '#fff3c4'),
      opts.keyLight,
    );
  }
  get uKeyIntensity() {
    return this.celModel.uKeyIntensity; // keep synced if keyLight.intensity animates
  }
  override setupLightingModel() {
    return this.celModel;
  }
}
```

### B. Unlit 3-band stylized shader (`MeshBasicNodeMaterial` — fast, zero cast shadows)

When you want explicit 3-color palette control (`litHex / midHex / shadowHex`) without directional
shadow maps (e.g. graphic sketches, sky clouds, or self-lit stylized props), use
`MeshBasicNodeMaterial` directly. Do **not** feed this unlit result into
`MeshStandardNodeMaterial.colorNode` (that causes double lighting); use Option A above whenever you
need cast shadows.

```ts
import * as THREE from 'three/webgpu';
import {
  Fn,
  color,
  dot,
  float,
  fwidth,
  max,
  mix,
  normalView,
  normalWorld,
  normalize,
  positionViewDirection,
  pow,
  smoothstep,
  uniform,
} from 'three/tsl';

const uSunDir = uniform(new THREE.Vector3(0.55, 0.75, 0.35).normalize());

export function makeUnlitCelMaterial(opts: {
  litHex: string;
  midHex: string;
  shadowHex: string;
  rimHex?: string;
}) {
  const celShade = Fn(() => {
    // World-space sun angle; view-space normal + positionViewDirection for rim (matching spaces)
    const ndl = dot(normalize(normalWorld), normalize(uSunDir));
    const fw = max(fwidth(ndl).mul(0.85), float(0.002));
    const band1 = smoothstep(float(-0.08).sub(fw), float(-0.08).add(fw), ndl);
    const band2 = smoothstep(float(0.42).sub(fw), float(0.42).add(fw), ndl);
    const base = mix(
      color(opts.shadowHex),
      mix(color(opts.midHex), color(opts.litHex), band2),
      band1,
    );

    const ndv = max(dot(normalize(normalView), normalize(positionViewDirection)), float(0));
    const rimRaw = pow(float(1).sub(ndv), float(3.2)).mul(band1);
    const rimFw = max(fwidth(rimRaw), float(0.01));
    const rim = smoothstep(float(0.45).sub(rimFw), float(0.45).add(rimFw), rimRaw);
    return base.add(color(opts.rimHex ?? '#fff3c4').mul(rim.mul(0.45)));
  });

  const mat = new THREE.MeshBasicNodeMaterial();
  mat.colorNode = celShade();
  return mat;
}
```

## 3. Outlines: three production approaches

| Method                            | Best for                                               | Trade-off                                                   |
| --------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------- |
| `toonOutlinePass(scene, camera)`  | Fast built-in outlines on `MeshToonNodeMaterial`       | Applies only to `MeshToonMaterial` / `MeshToonNodeMaterial` |
| Inverted-hull (`THREE.BackSide`)  | Hero characters, chunky props, stylized floating isles | Hard-edged low-poly needs baked `_SMOOTHNORMAL` attribute   |
| Screen-space normal + depth edges | Architectural lines, interior creases, mixed scenes    | Full-screen pass; linearize depth using the **scene** cam   |

### A. Built-in `toonOutlinePass` (verified `three@0.187.0`)

```ts
import * as THREE from 'three/webgpu';
import { toonOutlinePass } from 'three/tsl';

const renderPipeline = new THREE.RenderPipeline(renderer);
// Only meshes using MeshToonMaterial or MeshToonNodeMaterial receive the hull outline.
renderPipeline.outputNode = toonOutlinePass(scene, camera, new THREE.Color('#1a1d2e'), 0.0035, 1);
```

### B. Distance-stabilized inverted-hull outline with baked `_smoothnormal`

Hard-edged / flat-shaded low-poly meshes split vertices along creases, so extruding along
`normalLocal` tears gaps at every sharp corner. Bake area-weighted averaged smooth normals into a
glTF `_SMOOTHNORMAL` attribute (`vitrine-blender` →
`references/terrain-cutaways-and-hard-surface.md` §10). `GLTFLoader` lowercases custom attributes, so
read it via `attribute('_smoothnormal', 'vec3')` (use `normalLocal` only on already-smooth meshes):

```ts
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  clamp,
  color,
  float,
  length,
  normalLocal,
  normalize,
  positionLocal,
  positionWorld,
  uniform,
} from 'three/tsl';

export function makeInvertedHullMaterial(
  inkHex = '#191d2b',
  baseMeters = 0.012,
  hasSmoothNormalAttr = true,
) {
  const uThickness = uniform(baseMeters);
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  const dist = length(cameraPosition.sub(positionWorld));
  const distScale = clamp(dist.mul(0.08), float(0.4), float(2.5));
  const extrudeDir = hasSmoothNormalAttr
    ? normalize(attribute('_smoothnormal', 'vec3'))
    : normalLocal;
  mat.positionNode = positionLocal.add(extrudeDir.mul(uThickness.mul(distScale)));
  mat.colorNode = color(inkHex);
  return mat;
}
```

### C. Screen-space normal + linearized-depth edge pass in `RenderPipeline`

**Critical post-processing pitfall:** inside `RenderPipeline`, the full-screen `QuadMesh` builds
against an **orthographic** quad camera, so calling `linearDepth(depthSample)` returns raw
non-linear NDC depth untouched. Always linearize explicitly with the **scene camera's** `near`/`far`
via `perspectiveDepthToViewZ` + `viewZToOrthographicDepth`:

```ts
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  float,
  length,
  max,
  mix,
  mrt,
  normalView,
  output,
  pass,
  perspectiveDepthToViewZ,
  renderOutput,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec4,
  viewZToOrthographicDepth,
  viewportSize,
} from 'three/tsl';

const scenePass = pass(scene, camera, { samples: 0 });
scenePass.setMRT(mrt({ output, normal: normalView }));

const beauty = scenePass.getTextureNode('output');
const depthTex = scenePass.getTextureNode('depth');
const normalTex = scenePass.getTextureNode('normal');

const uNear = uniform(camera.near); // update if camera.near/far changes
const uFar = uniform(camera.far);
// perspectiveDepthToViewZ handles renderer.reversedDepthBuffer === true automatically in r187
// (only invert via float(1).sub(d) if feeding a manual reversed-Z target into a standard renderer).
const sampleLinDepth = (uvNode: THREE.Node<'vec2'>) => {
  const d = depthTex.sample(uvNode).r;
  return viewZToOrthographicDepth(perspectiveDepthToViewZ(d, uNear, uFar), uNear, uFar);
};

const texel = vec2(1).div(viewportSize);
const uvR = screenUV.add(vec2(texel.x, 0));
const uvU = screenUV.add(vec2(0, texel.y));

const dC = sampleLinDepth(screenUV);
const dR = sampleLinDepth(uvR);
const dU = sampleLinDepth(uvU);
const depthDiff = max(abs(dR.sub(dC)), abs(dU.sub(dC)));

const nC = normalTex.sample(screenUV).xyz;
const nR = normalTex.sample(uvR).xyz;
const nU = normalTex.sample(uvU).xyz;
const normalDiff = max(length(nR.sub(nC)), length(nU.sub(nC)));

// Fade outline on very distant background pixels (strictly low < high)
const distFade = smoothstep(float(0.65), float(0.95), dC).oneMinus();
const depthEdge = smoothstep(float(0.002), float(0.012), depthDiff);
const normalEdge = smoothstep(float(0.28), float(0.55), normalDiff);
const edgeMask = clamp(max(depthEdge, normalEdge).mul(distFade), float(0), float(1));

const inkedHdr = vec4(mix(beauty.rgb, color('#161925'), edgeMask.mul(0.85)), beauty.a);
const renderPipeline = new THREE.RenderPipeline(renderer);
renderPipeline.outputColorTransform = false;
renderPipeline.outputNode = renderOutput(inkedHdr);
```

For quick post-output luminance edges only, `import { sobel } from 'three/addons/tsl/display/SobelOperatorNode.js'`
runs a 3×3 Sobel operator directly on `renderOutput(...)`.

## 4. Posterization, cross-hatching & tactile paper grain

### Built-in `posterize` + subtle display-space paper grain

```ts
import {
  clamp,
  float,
  mix,
  mx_noise_float,
  posterize,
  renderOutput,
  screenCoordinate,
  vec3,
  vec4,
} from 'three/tsl';

// Apply after renderOutput() in display space (remember renderPipeline.outputColorTransform = false)
const display = renderOutput(hdr);
const banded = mix(display.rgb, posterize(display.rgb, float(6)), float(0.65)); // soft posterize
const paper = mx_noise_float(screenCoordinate.xy.mul(0.35)).mul(2).sub(1); // [-1, 1]
const textured = clamp(banded.add(vec3(paper.mul(0.035))), float(0), float(1));
renderPipeline.outputNode = vec4(textured, display.a);
```

### Luminance-driven screen-space cross-hatching (graphic monochrome / ink print)

```ts
import type * as THREE from 'three/webgpu';
import { Fn, abs, float, fract, luminance, mix, screenCoordinate, smoothstep } from 'three/tsl';

export const inkHatch = Fn(([rgb]: [THREE.Node<'vec3'>]) => {
  const lum = luminance(rgb);
  const p = screenCoordinate.xy;

  // Two diagonal screen-space hatch sets (45° and -45°), soft anti-aliased widths
  const d1 = abs(fract(p.x.add(p.y).mul(0.14)).sub(0.5));
  const d2 = abs(fract(p.x.sub(p.y).mul(0.14)).sub(0.5));
  const line1 = smoothstep(float(0.06), float(0.16), d1); // 0 on ink line, 1 on paper
  const line2 = smoothstep(float(0.06), float(0.16), d2);

  // Engage hatch 1 in mid-shadows (< 0.52), hatch 2 in deep shadows (< 0.26)
  const h1 = mix(line1, float(1), smoothstep(float(0.38), float(0.56), lum));
  const h2 = mix(line2, float(1), smoothstep(float(0.16), float(0.3), lum));
  return rgb.mul(h1.mul(h2));
});
```

## 5. Preserving mass, grounding & readability under NPR

- **Keep real cast shadows & contact AO:** flat cel worlds read as "pasted stickers" if props lack
  grounded contact shadows on the floor or island deck. Use Option A (`HueShiftedCelMaterial`) or
  `MeshToonNodeMaterial` + directional shadow maps and baked vertex AO (`COLOR_0`) so shadows step
  cleanly into the shadow tint.
- **Silhouette hierarchy first:** test the hero establishing shot at 10% grayscale thumbnail size. Clean, chunky shapes
  with 2–3 distinct value groups beat noisy high-frequency textures under outlines.
- **Never outline sub-pixel clutter:** fade screen-space outlines with linear depth (`distFade`) and
  omit inverted-hull meshes on distant grass cards or tiny particles so the horizon stays crisp.
- **Shadow hue discipline:** shift shadow bands cool (`#263859`, `#352f5b`) under warm sunlight, or
  warm umber under cool overcast skies; never tint shadows pure neutral gray.
