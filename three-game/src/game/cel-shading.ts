import * as THREE from 'three';

/** Three fixed light bands keep scene materials inside one low-color comic palette. */
export function createCelGradient() {
  const ramp = new THREE.DataTexture(new Uint8Array([
    76,76,76,255, 146,146,146,255, 224,224,224,255,
  ]),3,1,THREE.RGBAFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

export const CEL_OUTLINE_COLOR = '#171923';
export const CEL_OUTLINE_PIXELS = 1.25;
