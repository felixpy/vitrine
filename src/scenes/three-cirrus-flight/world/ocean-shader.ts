import {
  cameraPosition,
  clamp,
  color,
  Discard,
  dot,
  exp,
  float,
  Fn,
  If,
  length,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { AerialPerspectiveApplyFn, CloudShadowSampleFn } from '../types';
import { fbm3TSL, vnoise2TSL } from './terrain-geometry';
import type { TerrainDemSamplers, TerrainShaderUniforms } from './terrain-shader';

const sampleOceanWaveHeightTSL = Fn(
  ([xz, t, wind, chopFade]: [
    THREE.Node<'vec2'>,
    THREE.Node<'float'>,
    THREE.Node<'float'>,
    THREE.Node<'float'>,
  ]) => {
    const warpX = vnoise2TSL(xz.mul(0.0022).add(vec2(t.mul(0.04), t.mul(-0.03))))
      .sub(0.5)
      .mul(48.0);
    const warpZ = vnoise2TSL(xz.mul(0.0022).add(vec2(t.mul(-0.03), t.mul(0.05))))
      .sub(0.5)
      .mul(48.0);
    const p = xz.add(vec2(warpX, warpZ));

    const s1 = vnoise2TSL(p.mul(0.0068).add(vec2(t.mul(0.16), t.mul(-0.1))));
    const s2 = vnoise2TSL(
      vec2(p.x.mul(0.0112).sub(p.y.mul(0.0079)), p.x.mul(0.0079).add(p.y.mul(0.0112))).add(
        vec2(t.mul(-0.13), t.mul(0.19)),
      ),
    );
    const c1 = vnoise2TSL(
      vec2(p.x.mul(0.031).add(p.y.mul(0.019)), p.y.mul(0.031).sub(p.x.mul(0.019))).add(
        vec2(t.mul(0.38), t.mul(0.27)),
      ),
    );
    const c2 = vnoise2TSL(
      vec2(p.x.mul(-0.068).add(p.y.mul(0.049)), p.x.mul(0.049).add(p.y.mul(0.068))).add(
        vec2(t.mul(-0.58), t.mul(0.46)),
      ),
    );
    const c3 = vnoise2TSL(p.mul(0.145).add(vec2(t.mul(0.84), t.mul(-0.71))));

    const macroSwell = s1.mul(0.54).add(s2.mul(0.46));
    const microChop = c1.mul(0.5).add(c2.mul(0.32)).add(c3.mul(0.18)).mul(chopFade);
    return macroSwell.add(microChop.mul(0.65)).mul(wind);
  },
);

export function createOceanMaterial(params: {
  uniforms: TerrainShaderUniforms;
  samplers: TerrainDemSamplers;
  applyAerialPerspective: AerialPerspectiveApplyFn;
  sampleCloudShadow: CloudShadowSampleFn;
}): THREE.MeshBasicNodeMaterial {
  const {
    uniforms: { uElapsed, uSunDir, uSunColor, uSkyColor, uWindStrength, uLightningFlash },
    samplers: { sampleTerrainDemTSL },
    applyAerialPerspective,
    sampleCloudShadow,
  } = params;

  const oceanMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.FrontSide,
    transparent: false,
    depthWrite: true,
  });

  const oceanColorNode = Fn(() => {
    const wp = positionWorld;
    const xz = vec2(wp.x, wp.z);
    const camVec = cameraPosition.sub(wp);
    const camDist = length(camVec).toVar();
    const viewDir = camVec.div(max(camDist, float(0.001))).toVar();

    const terrainDem = sampleTerrainDemTSL(xz);
    const depth = max(terrainDem.x.negate(), float(0.0)).toVar();

    const t = uElapsed;
    const wind = clamp(uWindStrength, float(0.35), float(2.0)).toVar();
    const chopFade = smoothstep(float(8_000.0), float(38_000.0), camDist).oneMinus().toVar();
    const swellFade = smoothstep(float(25_000.0), float(180_000.0), camDist).oneMinus();

    const waveEps = clamp(camDist.mul(0.0024), float(2.5), float(32.0)).toVar();
    const w0 = sampleOceanWaveHeightTSL(xz, t, wind, chopFade);
    const wx = sampleOceanWaveHeightTSL(xz.add(vec2(waveEps, 0.0)), t, wind, chopFade);
    const wz = sampleOceanWaveHeightTSL(xz.add(vec2(0.0, waveEps)), t, wind, chopFade);

    const slopeScale = float(1.42).mul(swellFade);
    const gx = wx.sub(w0).div(waveEps).mul(slopeScale);
    const gz = wz.sub(w0).div(waveEps).mul(slopeScale);
    const nWater = normalize(vec3(gx.negate(), float(1.0), gz.negate())).toVar();

    const sigma = vec3(0.24, 0.075, 0.032);
    const transmittance = exp(sigma.negate().mul(depth));

    const cloudTransmittance = clamp(sampleCloudShadow(xz), float(0.24), float(1.0)).toVar();
    const sunElevFactor = clamp(uSunDir.y.mul(2.3).add(0.2), float(0.16), float(1.18));
    const nearShoreFade = smoothstep(float(10_000.0), float(28_000.0), camDist).oneMinus().toVar();

    const wetShoreEdge = smoothstep(float(0.0), float(2.8), depth);
    const litSandBed = mix(
      color('#1d2c36'),
      mix(color('#5c584a'), color('#8a7e64'), nearShoreFade.mul(0.55)),
      wetShoreEdge,
    )
      .mul(uSunColor.mul(cloudTransmittance).mul(0.72).add(uSkyColor.mul(0.42)))
      .mul(sunElevFactor);
    const shallowTurquoise = mix(color('#063d50'), color('#0a5c6c'), nearShoreFade.mul(0.65))
      .mul(sunElevFactor)
      .mul(mix(float(0.56), float(1.0), cloudTransmittance));
    const deepAbyss = color('#03162b').mul(mix(float(0.66), float(1.0), sunElevFactor));
    const volumeInscatter = mix(
      shallowTurquoise,
      deepAbyss,
      smoothstep(float(2.4), float(28.0), depth),
    );
    const waterBody = litSandBed
      .mul(transmittance)
      .add(volumeInscatter.mul(vec3(1.0).sub(transmittance)));

    const ndv = clamp(dot(nWater, viewDir), float(0.02), float(1.0));
    const fresnel = mix(float(0.02), float(0.95), pow(float(1.0).sub(ndv), float(5.0)));

    const reflDir = reflect(viewDir.negate(), nWater);
    const reflUp = clamp(reflDir.y, float(0.0), float(1.0));
    const reflSunDot = max(dot(reflDir, uSunDir), float(0.0));
    const horizonRefl = mix(
      uSkyColor.mul(1.08),
      uSunColor.mul(0.92),
      pow(reflSunDot, float(3.2)).mul(0.68),
    );
    const zenithRefl = uSkyColor.mul(0.42);
    const reflectedSky = mix(horizonRefl, zenithRefl, pow(reflUp, float(0.52))).mul(
      mix(float(0.58), float(1.0), cloudTransmittance),
    );

    const surface = mix(waterBody, reflectedSky, fresnel).toVar();

    const halfV = normalize(uSunDir.add(viewDir));
    const ndh = max(dot(nWater, halfV), float(0.0));
    const sunGlint = pow(ndh, float(48.0))
      .mul(0.36)
      .add(pow(ndh, float(390.0)).mul(3.8))
      .mul(uSunColor)
      .mul(cloudTransmittance)
      .mul(smoothstep(float(0.0), float(0.08), uSunDir.y));
    surface.addAssign(sunGlint);

    const foamBand = smoothstep(float(1.45), float(5.5), depth)
      .oneMinus()
      .mul(smoothstep(float(0.35), float(1.45), depth));
    const foamNoise = fbm3TSL(xz.mul(0.036).add(vec2(t.mul(0.1), t.mul(-0.08))));
    const surfWave = sin(depth.mul(1.85).sub(t.mul(1.65)).add(foamNoise.mul(6.2)))
      .mul(0.5)
      .add(0.5);
    const shoreFoam = smoothstep(float(0.46), float(0.86), surfWave.add(foamBand.mul(0.42)))
      .mul(foamBand)
      .mul(nearShoreFade.mul(0.52));

    const stormMask = smoothstep(float(1.1), float(1.85), wind);
    const capNoise = vnoise2TSL(xz.mul(0.082).add(vec2(t.mul(0.3), t.mul(0.19))));
    const whitecaps = smoothstep(float(0.71), float(0.91), capNoise.add(w0.mul(0.18)))
      .mul(stormMask)
      .mul(0.44)
      .mul(chopFade);

    const foamColor = mix(
      color('#dae8f2'),
      uSunColor.mul(0.4).add(color('#bacbd9')),
      float(0.32),
    ).mul(mix(float(0.62), float(1.0), cloudTransmittance));
    surface.assign(
      mix(surface, foamColor, clamp(shoreFoam.add(whitecaps), float(0.0), float(0.82))),
    );

    surface.addAssign(color('#b6d6ff').mul(uLightningFlash).mul(fresnel.mul(0.86).add(0.14)));

    // 1.1 m shoreline overlap with terrainColorNode (-0.45 m) prevents 1px shoreline sky holes.
    If(terrainDem.x.greaterThan(float(0.65)), () => {
      Discard();
    });

    return applyAerialPerspective(surface, wp);
  })();

  oceanMat.colorNode = oceanColorNode;
  return oceanMat;
}
