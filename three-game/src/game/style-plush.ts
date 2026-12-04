import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

/* ------------------------------------------------------------------ *
 * 形体：所有东西都是“塞了棉花的布艺件”——没有硬棱角。
 * ------------------------------------------------------------------ */

function pearSphere() {
  const sphere = new THREE.SphereGeometry(.5, 22, 16);
  const position = sphere.attributes.position, normal = sphere.attributes.normal;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const taper = 1 - .58 * y;
    const nx = normal.getX(i), nz = normal.getZ(i);
    position.setXYZ(i, x * taper, y, z * taper);
    normal.setXYZ(i, nx / taper, normal.getY(i) + .58 * (x * nx + z * nz) / taper, nz / taper);
  }
  sphere.normalizeNormals();
  return sphere;
}

/** 松树：圆钝的锥体，像一顶毛线帽。 */
function softCone() {
  const profile: [number, number][] = [[0, .5], [.12, .46], [.24, .3], [.36, .06], [.46, -.22], [.5, -.42], [.44, -.5], [0, -.5]];
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 18);
}

export function plushShapes() {
  return {
    plushBlock: new RoundedBoxGeometry(1, 1, 1, 2, .12),
    /** 屋顶绒条：圆角半径取到三分之一，截面接近胶囊。 */
    plushPanel: new RoundedBoxGeometry(1, 1, 1, 3, .33),
    plushDrum: new THREE.CylinderGeometry(.5, .5, 1, 16),
    plushHorizontalDrum: new THREE.CylinderGeometry(.5, .5, 1, 16).rotateX(Math.PI / 2),
    plushRound: new THREE.SphereGeometry(.5, 20, 14),
    plushCanopy: pearSphere(),
    plushCone: softCone(),
  };
}

/* ------------------------------------------------------------------ *
 * 绒面贴图：程序生成的短纤维，用三向投影贴到任意形体上。
 * ------------------------------------------------------------------ */

function hash(index: number) {
  const value = Math.imul(index ^ (index >>> 16), 0x45d9f3b);
  return ((Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0) % 65536) / 65536;
}

/** 256² 可无缝平铺的绒面高度图：大量短而微弯的纤维，亮暗交替。 */
export function createPileTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  for (let i = 0; i < 4200; i++) {
    const x = hash(i * 5 + 1) * size, y = hash(i * 5 + 2) * size;
    const angle = hash(i * 5 + 3) * Math.PI * 2;
    const length = 5 + hash(i * 5 + 4) * 11;
    const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
    const light = hash(i * 5 + 5) > .5;
    ctx.strokeStyle = light ? `rgba(255,255,255,${.20 + hash(i * 7) * .30})` : `rgba(0,0,0,${.18 + hash(i * 7) * .30})`;
    ctx.lineWidth = 1.1 + hash(i * 11) * 1.5;
    // 画 9 份保证平铺无缝。
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox < -12 || x + ox > size + 12 || y + oy < -12 || y + oy > size + 12) continue;
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.quadraticCurveTo(x + ox + dx * .5 - dy * .35, y + oy + dy * .5 + dx * .35, x + ox + dx, y + oy + dy);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  return texture;
}

/** 接触阴影贴花：柔和的椭圆暗部，插在物体与地面的交界处。 */
export function createContactShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2 - 2);
  gradient.addColorStop(0, 'rgba(255,255,255,.96)');
  gradient.addColorStop(.42, 'rgba(255,255,255,.68)');
  gradient.addColorStop(.72, 'rgba(255,255,255,.24)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/* ------------------------------------------------------------------ *
 * 毛毡材质：绒面起伏 + 掠射角绒毛提亮 + 可选缝线。
 * ------------------------------------------------------------------ */

export type Stitch = 'none' | 'edge' | 'meridian';

export function makeFeltMaterial(opacity: number, pile: THREE.Texture, stitch: Stitch = 'none') {
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.transparent = opacity < 1;
  material.opacity = opacity;
  material.depthWrite = opacity >= 1;
  material.customProgramCacheKey = () => `felt-${stitch}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.uPile = { value: pile };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFeltWorld;
        varying vec3 vFeltLocal;
        varying vec3 vFeltNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFeltLocal = position;
        vFeltNormal = normal;
        // 绒面锚定在物件自身坐标上，缩放后纤维密度保持一致，动画时也不会滑动。
        vFeltWorld = position * vec3(length(instanceMatrix[0].xyz),
          length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFeltWorld;
        varying vec3 vFeltLocal;
        varying vec3 vFeltNormal;
        uniform sampler2D uPile;
        float feltHash(vec3 p) {
          p = fract(p * .1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        // 低频的“填充起伏”：棉花塞得不匀造成的柔和明暗。
        float feltLump(vec3 p) {
          vec3 cell = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = mix(mix(feltHash(cell), feltHash(cell + vec3(1,0,0)), f.x),
                        mix(feltHash(cell + vec3(0,1,0)), feltHash(cell + vec3(1,1,0)), f.x), f.y);
          float b = mix(mix(feltHash(cell + vec3(0,0,1)), feltHash(cell + vec3(1,0,1)), f.x),
                        mix(feltHash(cell + vec3(0,1,1)), feltHash(cell + vec3(1,1,1)), f.x), f.y);
          return mix(a, b, f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 fp = vFeltWorld;
        vec3 fw = pow(abs(normalize(vFeltNormal)), vec3(4.0));
        fw /= max(dot(fw, vec3(1.0)), .001);
        // 一张 256² 的绒面贴图铺 54 个世界单位：单根纤维约 1~3 个世界单位。
        // 铺得太密会被 mipmap 抹平，铺得太疏会像揉皱的纸。
        vec3 fuv = fp / 54.0;
        float fibre = dot(fw, vec3(texture2D(uPile, fuv.zy, -0.4).r,
          texture2D(uPile, fuv.xz + .27, -0.4).r, texture2D(uPile, fuv.xy + .51, -0.4).r));
        float lump = feltLump(fp / 19.0);
        float relief = fibre - .5;
        diffuseColor.rgb *= 1.0 + relief * 1.22 + (lump - .5) * .26;
        diffuseColor.rgb += vec3(.07, .058, .038) * max(0.0, relief);
        ${stitch === 'edge' ? `
          // 沿盒体棱边走一圈手工缝线：断续的浅色线迹。
          vec3 q = abs(vFeltLocal);
          float edge = min(min(max(q.x, q.y), max(q.y, q.z)), max(q.x, q.z));
          float band = 1.0 - smoothstep(.02, .05, abs(edge - .085));
          float along = fract(dot(fp, vec3(.11, .13, .09)));
          float dash = smoothstep(.18, .3, along) * (1.0 - smoothstep(.68, .8, along));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35 + .06, band * dash * .75);
        ` : ''}
        ${stitch === 'meridian' ? `
          // 树冠上一条缝合线，针脚清晰。
          float seam = 1.0 - smoothstep(.008, .02, abs(vFeltLocal.x - .03));
          float along = fract(atan(vFeltLocal.y, vFeltLocal.z) * 5.1);
          float thread = smoothstep(.14, .26, along) * (1.0 - smoothstep(.6, .74, along));
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - seam * .2),
            diffuseColor.rgb * 1.5 + .04, seam * thread * .8);
        ` : ''}`)
      .replace('#include <opaque_fragment>', `
        // 掠射角：绒毛在轮廓处被逆光打亮，这是“毛绒”读感的关键。
        float nap = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2);
        outgoingLight += (diffuseColor.rgb * .42 + vec3(.1, .088, .06)) * nap * (.55 + fibre * .95);
        #include <opaque_fragment>`);
  };
  return material;
}

/* ------------------------------------------------------------------ *
 * 绒毛卡片：在形体表面撒一批朝外的小毛簇，让轮廓真正“炸毛”。
 * ------------------------------------------------------------------ */

export function makeFurBrush() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  let seed = 8751;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  ctx.lineCap = 'round';
  for (let i = 0; i < 1500; i++) {
    const root = 6 + random() * 84;
    const direction = (root - 48) * .16 + (random() - .5) * 8;
    const end = 24 + random() * 58;
    const gradient = ctx.createLinearGradient(0, 94, 0, end);
    gradient.addColorStop(0, 'rgba(255,255,255,.36)');
    gradient.addColorStop(.22, 'rgba(255,255,255,.78)');
    gradient.addColorStop(.74, 'rgba(255,255,255,.9)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = gradient;
    ctx.lineWidth = .34 + random() * .42;
    ctx.beginPath();
    ctx.moveTo(root, 96);
    ctx.bezierCurveTo(root + direction * .2, 78, root + direction * .76, end + 22, root + direction, end);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function makeFurCards(surface: THREE.BufferGeometry, count: number) {
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(surface)).build();
  const positions: number[] = [], normals: number[] = [], corners: number[] = [], uvs: number[] = [], indices: number[] = [];
  const anchor = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    sampler.sample(anchor, normal);
    const turn = (i * .618033989) % 1;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      positions.push(anchor.x, anchor.y, anchor.z);
      normals.push(normal.x, normal.y, normal.z);
      corners.push(u - .5, v, turn);
      uvs.push(u, v);
    }
    const j = i * 4;
    indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('furCorner', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setIndex(indices);
  return geometry;
}

export function makeFurMaterial(brush: THREE.Texture) {
  const material = new THREE.MeshBasicMaterial({
    map: brush, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: .95,
  });
  material.forceSinglePass = true;
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 furCorner;\nvarying float furLight;\nvarying float furCoverage;')
      .replace('#include <project_vertex>', `
        vec3 size = max(vec3(.001), vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)));
        mat3 axes = mat3(instanceMatrix[0].xyz / size.x, instanceMatrix[1].xyz / size.y, instanceMatrix[2].xyz / size.z);
        vec3 n = normalize(axes * (normal / size));
        vec3 viewN = normalize(mat3(viewMatrix) * n);
        vec2 dir = viewN.xy / max(length(viewN.xy), .001);
        vec2 across = vec2(-dir.y, dir.x);
        float grazing = 1.0 - abs(viewN.z);
        furCoverage = .34 + .62 * grazing * grazing;
        float lengthFur = clamp(sqrt(min(size.x, min(size.y, size.z))) * .56, 1.1, 5.2)
          * (.72 + .28 * grazing) * (.86 + .24 * furCorner.z);
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(transformed, 1.0);
        mvPosition.xyz += viewN * ((furCorner.y - .14) * lengthFur);
        mvPosition.xy += across * lengthFur * (furCorner.x * .93 + furCorner.y * .10);
        mvPosition.xy += vec2(cos(furCorner.z * 6.283), sin(furCorner.z * 6.283)) * furCorner.y * lengthFur * .12;
        furLight = .84 + .16 * dot(n, normalize(vec3(-.45, .85, .42))) + .12 * furCorner.y;
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float furLight;\nvarying float furCoverage;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.a *= furCoverage * smoothstep(0.04, .52, vMapUv.y);
        diffuseColor.rgb = diffuseColor.rgb * furLight + vec3(.06, .05, .03) * vMapUv.y;`);
  };
  return material;
}

/* ------------------------------------------------------------------ *
 * 配色
 * ------------------------------------------------------------------ */

/** 奶油色绒布墙 + 抓绒红屋顶 + 浅橙脊条/封檐。 */
export const PLUSH_ART: Record<string, {
  wall: string; trim: string; roof: string; rib: string; ridge: string; rise: number;
}> = {
  island: { wall: '#f6e6c6', trim: '#ead7b0', roof: '#b93f36', rib: '#c94b40', ridge: '#e88f66', rise: .235 },
  harbor: { wall: '#ece6d8', trim: '#d2dad6', roof: '#4a8fa6', rib: '#5a9db3', ridge: '#8fc4d4', rise: .12 },
  foundry: { wall: '#eeded0', trim: '#dcc8ac', roof: '#c4523a', rib: '#d2624a', ridge: '#eb906b', rise: .13 },
  hatchery: { wall: '#f2ebd2', trim: '#dbd2a2', roof: '#b39a38', rib: '#c2a945', ridge: '#dcc96e', rise: .21 },
  outpost: { wall: '#f1f3f1', trim: '#d2e0e3', roof: '#669fb2', rib: '#76adbf', ridge: '#a3ced9', rise: .12 },
  airbase: { wall: '#ebe9dd', trim: '#d0d0bb', roof: '#77924a', rib: '#86a156', ridge: '#aac476', rise: .10 },
  mausoleum: { wall: '#efe9e5', trim: '#d9cbdb', roof: '#8762a0', rib: '#9672ae', ridge: '#b998cd', rise: .19 },
  vehicleRange: { wall: '#efe8d3', trim: '#dbcfA2', roof: '#ba9b40', rib: '#c8aa4c', ridge: '#dfc576', rise: .12 },
};

/** 毛毡地面：草绿毡 + 暖沙色路毡。 */
export const PLUSH_BIOME: Record<string, [string, string]> = {
  island: ['#8faa52', '#d9b888'], harbor: ['#8fa397', '#d2cab6'],
  foundry: ['#a39678', '#cdbb9a'], hatchery: ['#93a55c', '#d2ba88'],
  outpost: ['#cfe0e2', '#bfcdd0'], mausoleum: ['#a39f86', '#d5c8aa'],
  airbase: ['#948f82', '#bcbcb2'], vehicleRange: ['#98a374', '#c6c6ae'],
};

export const PLUSH_TREE: Record<string, { canopy: string; canopyLight: string; trunk: string }> = {
  island: { canopy: '#93ad4c', canopyLight: '#a9c05c', trunk: '#a8784a' },
  harbor: { canopy: '#7d9a80', canopyLight: '#93b096', trunk: '#8a7462' },
  foundry: { canopy: '#a58856', canopyLight: '#b99b6b', trunk: '#8a6558' },
  hatchery: { canopy: '#8a9c48', canopyLight: '#a2b45c', trunk: '#8a7048' },
  outpost: { canopy: '#cbe0dc', canopyLight: '#e4efec', trunk: '#93a0a2' },
  mausoleum: { canopy: '#7f9578', canopyLight: '#97ad90', trunk: '#7d6c5c' },
  airbase: { canopy: '#8a9760', canopyLight: '#a3ae7c', trunk: '#7d705f' },
  vehicleRange: { canopy: '#96a364', canopyLight: '#aeb97e', trunk: '#857758' },
};

/* ------------------------------------------------------------------ *
 * 地面与水面
 * ------------------------------------------------------------------ */

/** 毡布地面：整片短绒，用成千上万根微弯的短纤维叠出方向感。 */
export function paintFeltGround(ctx: CanvasRenderingContext2D, width: number, height: number,
  count: number, light: string, dark: string) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass === 0 ? light : dark;
    ctx.lineWidth = .8;
    ctx.beginPath();
    for (let i = pass; i < count; i += 2) {
      const x = hash(i * 4 + 1) * width, y = hash(i * 4 + 2) * height;
      const angle = hash(i * 4 + 3) * Math.PI * 2;
      const length = .9 + hash(i * 4 + 4) * 2.3;
      const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + dx * .55 - dy * .42, y + dy * .55 + dx * .42, x + dx, y + dy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** 路毡与草地之间的手工缝线：一圈断续的浅色针脚。 */
export function paintStitchPath(ctx: CanvasRenderingContext2D, trace: () => void, color: string) {
  ctx.save();
  ctx.setLineDash([5, 4.2]);
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  trace();
  ctx.stroke();
  ctx.restore();
}

type WaterPiece = { x: number; y: number; r: number; w?: number; h?: number };

/**
 * 绗缝水面：深浅两色毛毡圈叠出等高线，每一圈交界处压一道缝线，
 * 表面再撒短绒——参考图里那片“缝出来的湖”。
 */
export function paintFeltWater(ctx: CanvasRenderingContext2D, pieces: readonly WaterPiece[],
  width: number, height: number) {
  if (!pieces.length) return;
  const scale = Math.min(1, 1000 / Math.max(width, height));
  const layer = document.createElement('canvas');
  layer.width = Math.ceil(width * scale);
  layer.height = Math.ceil(height * scale);
  const { width: w, height: h } = layer;
  const brush = layer.getContext('2d')!;
  const depth = new Uint16Array(w * h);

  for (const piece of pieces) {
    const rectangular = !!(piece.w && piece.h);
    const rx = rectangular ? piece.w! / 2 : piece.r;
    const ry = rectangular ? piece.h! / 2 : piece.r;
    for (let y = Math.max(0, Math.floor((piece.y - ry) * scale)); y < Math.min(h, (piece.y + ry) * scale); y++) {
      const dy = (y + .5) / scale - piece.y;
      const span = rectangular ? rx : Math.sqrt(Math.max(0, rx * rx - dy * dy));
      const start = Math.max(0, Math.ceil((piece.x - span) * scale - .5));
      const end = Math.min(w, Math.ceil((piece.x + span) * scale - .5));
      depth.fill(1024, y * w + start, y * w + end);
    }
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (depth[i]) depth[i] = Math.min(depth[i], depth[i - 1] + 3, depth[i - w] + 3, depth[i - w - 1] + 4, depth[i - w + 1] + 4);
  }
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) {
    const i = y * w + x;
    if (depth[i]) depth[i] = Math.min(depth[i], depth[i + 1] + 3, depth[i + w] + 3, depth[i + w - 1] + 4, depth[i + w + 1] + 4);
  }

  const image = brush.createImageData(w, h);
  // 从岸到心：浅玉 → 青碧 → 深海军蓝。每一档是一块独立的绒布，交界处压缝。
  const palette = [
    [151, 201, 178], [116, 179, 166], [81, 151, 151], [52, 116, 134], [32, 78, 106],
  ];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!depth[i]) continue;
    const d = depth[i] / (3 * scale);
    // Beer-Lambert：光穿过越厚的绒层被吸收得越多，得到真实水深的色调。
    // 再把连续深度量化成等高线色带——参考图里水就是一圈圈不同颜色的布拼出来的。
    const absorption = 1 - Math.exp(-d * .012);
    const contour = absorption * palette.length;
    const band = Math.min(palette.length - 1, Math.floor(contour));
    const phase = contour - band;
    // 缝线宽度按世界单位算，和屋顶针脚（约 2.5 单位宽）一致，不随水深变化。
    const gx = depth[i + 1] - depth[i - 1], gy = depth[i + w] - depth[i - w];
    const slope = Math.max(.0001, Math.hypot(gx, gy) / 3 * palette.length * .012 * Math.exp(-.012 * d));
    const seam = Math.min(phase, 1 - phase) / slope < 1.2;
    // 针脚沿等高线的切线走（梯度转 90°），不再按 x/y 轴切，转弯处才不会互相交叉。
    const length = Math.hypot(gx, gy);
    const tx = length > .001 ? -gy / length : 1, ty = length > .001 ? gx / length : 0;
    const along = (((x * tx + y * ty) / scale) % 11.5 + 11.5) % 11.5;
    // 一针 3.6 单位、间隔 11.5 单位 —— 与屋顶那排针脚的尺寸一致。
    const thread = along < 3.6;
    const grain = (Math.sin(x * .47 + y * .23) + Math.cos(y * .39 - x * .17)) * 3;
    const base = palette[band];
    let r = base[0] + grain - band * 1.5;
    let g = base[1] + grain - band * 1.5;
    let b = base[2] + grain - band * 1.5;
    if (seam) {
      r -= 22; g -= 20; b -= 16;
      if (thread) { r = 238; g = 224; b = 192; }
    }
    if (d < 4) { r += 13; g += 15; b += 11; }
    // 岸线包边缝同样按切线定向、同尺寸针脚；只认整体外边界，不描每个重叠圆。
    const coast = !depth[i - 1] || !depth[i + 1] || !depth[i - w] || !depth[i + w];
    if (coast && along < 3.6) {
      r = 240; g = 227; b = 197;
    }
    const pixel = i * 4;
    image.data[pixel] = r;
    image.data[pixel + 1] = g;
    image.data[pixel + 2] = b;
    image.data[pixel + 3] = 255;
  }
  brush.putImageData(image, 0, 0);
  const shorePath = () => {
    ctx.beginPath();
    for (const piece of pieces) {
      if (piece.w && piece.h) ctx.rect(piece.x - piece.w / 2, piece.y - piece.h / 2, piece.w, piece.h);
      else { ctx.moveTo(piece.x + piece.r, piece.y); ctx.arc(piece.x, piece.y, piece.r, 0, Math.PI * 2); }
    }
  };
  // 水这块厚绒布压在草毡上的接触阴影：先铺暗部，再用不透明水层盖住内侧。
  ctx.save();
  ctx.shadowColor = 'rgba(48,42,31,.44)';
  ctx.shadowBlur = 15; ctx.shadowOffsetX = 3; ctx.shadowOffsetY = 5;
  ctx.strokeStyle = 'rgba(52,46,34,.2)'; ctx.lineWidth = 10;
  shorePath(); ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(layer, 0, 0, width, height);
  ctx.restore();
  // 表面短绒。
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = .85;
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass === 0 ? 'rgba(190,222,206,.22)' : 'rgba(18,58,62,.2)';
    ctx.beginPath();
    for (let i = pass; i < depth.length; i += 2) {
      if (depth[i] < 5) continue;
      const x = (i % w + hash(i + 801)) / scale;
      const y = (Math.floor(i / w) + hash(i + 1571)) / scale;
      const angle = hash(i + 2799) * Math.PI * 2;
      const length = .9 + hash(i + 5483) * 2.2;
      const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + dx * .56 - dy * .45, y + dy * .56 + dx * .45, x + dx, y + dy);
    }
    ctx.stroke();
  }
  ctx.restore();
}
