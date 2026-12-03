// 把程序化枪模的众多零件合并成单一带顶点色的几何体，供 InstancedMesh 批渲染。
// 这样同屏每把枪仍是 1 个 draw call，保持俯视大战场的性能。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildGunModel, hasGunModel } from './gun-models';
import { modsKey, type TuneType } from './warehouse';
import { createCelGradient } from './cel-shading';

type GunGeometry = { geometry: THREE.BufferGeometry; muzzle: THREE.Vector3 };
const cache = new Map<string, GunGeometry>();
const white = new THREE.Color('#ffffff');

/** 合并某把枪的全部零件：烘焙世界变换与材质颜色到顶点色。 */
export function gunGeometry(id: string, mods: readonly TuneType[] = []): GunGeometry {
  const key = `${id}|${modsKey(mods)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const useId = hasGunModel(id) ? id : 'rifle';
  const model = buildGunModel(useId, mods);
  model.group.updateMatrixWorld(true);
  const muzzle = model.muzzle?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(1.5, .1, 0);
  const parts: THREE.BufferGeometry[] = [];
  model.group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    const material = mesh.material as THREE.MeshStandardMaterial;
    const col = material?.color ?? white;
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // 合并要求所有几何属性集合一致；仅保留 position/normal/uv/color。
    for (const key of Object.keys(geo.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') geo.deleteAttribute(key);
    }
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    parts.push(geo);
  });
  const merged = parts.length ? mergeGeometries(parts, false) : new THREE.BufferGeometry();
  parts.forEach((p) => p.dispose());
  model.group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) mesh.geometry.dispose();
  });
  const geometry = merged ?? new THREE.BufferGeometry();
  const result = { geometry, muzzle };
  cache.set(key, result);
  return result;
}

/** Weapons share the scene's cel bands so their baked colors do not read as separate PBR props. */
export function gunMaterial(): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ vertexColors:true, gradientMap:createCelGradient() });
}
