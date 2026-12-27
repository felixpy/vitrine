import { texture } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { ArtworkContext } from '../../stage';
import { windWidth, writeWind } from './wind';
import { project } from './project';
import { exposePigments } from '../../splats/exposure';
import { miniatures } from './miniatures';
import { dabMaterial } from '../../splats/dabs';
import type { Pigments } from '../../splats/pigment';
import { gaussianMaterial } from '../../splats/material';

export function hang(ctx: ArtworkContext, batch: Pigments) {
  const { scene, disposables } = ctx;
  return exposePigments(ctx, batch, 112, ({ frame, lens, scope, turn, impacts }) => {
    const flexels = new Float32Array(windWidth * 3 * 4);
    const wind = disposables.track(
      new THREE.DataTexture(flexels, windWidth, 3, THREE.RGBAFormat, THREE.FloatType),
    );
    wind.needsUpdate = true;

    const living = dabMaterial(gaussianMaterial, lens, scope, turn);
    const small = miniatures(living, batch.subject);
    scene.add(small.mesh);

    return {
      project: (data, corner) =>
        project(
          data,
          corner,
          frame,
          lens,
          scope,
          turn,
          impacts,
          texture(wind),
        ) as THREE.Node<'mat4'>,
      prepare(time, view) {
        writeWind(flexels, time, view === 4);
        small.update(time, view, flexels);
        wind.needsUpdate = true;
      },
    };
  });
}
