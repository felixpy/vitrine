import * as THREE from 'three/webgpu';
import { color, float, vertexColor } from 'three/tsl';

export const yellow = 0xffca46;
export const tips = 0x674933;

export function createSkin() {
  const skin = new THREE.MeshSSSNodeMaterial({
    vertexColors: true,
    roughness: 0.482,
    ior: 1.438,
    specularIntensity: 0.75,
  });
  skin.thicknessColorNode = color(0xffac42).mul(vertexColor().r);
  skin.thicknessScaleNode = float(0.84);
  skin.thicknessPowerNode = float(2.33);
  skin.thicknessAttenuationNode = float(0.108);
  skin.thicknessAmbientNode = float(0.139);
  skin.thicknessDistortionNode = float(0.27);
  return skin;
}
