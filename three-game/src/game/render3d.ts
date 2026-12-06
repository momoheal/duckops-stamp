import * as THREE from 'three';
import type { BossBurst, FireZone, Game } from './game';
import { CELEBRATION_SHOTS, EXTRACT_CELEBRATION_TIME, FEATHER_COLORS, P_DUST, P_FIRE, P_MUZZLE, P_RING, P_SMOKE, P_SPARK, TAU } from './game';
import type { Floor, RaidMapId, SceneryProp, Solid } from './map';
import { FIELD_INSET, exteriorDoors, fieldRows } from './map';
import { BARRIER_FINISH, LOOT_BOX_FINISH, STORAGE_RACK_FINISH, STORAGE_RACK_STOCK, VENDING_FINISH, VENDING_STOCK_COLORS } from './scenery';
import { americanTruck } from './truck-scenery';
import { PROJECTILES, PROJECTILE_CORE, PROJECTILE_EDGE, PROJECTILE_INNER, projectileFrame, type ProjectileShape, type ProjectileVisual } from './projectiles';
import type { Enemy } from './game';
import { createTerrain } from './terrain3d';
import { BURN_COLOR, RAD_COLOR, QUAKE_STEPS, SKILL_BASE } from './data';
import { gunGeometry, gunMaterial } from './gun-instances';
import { CEL_OUTLINE_COLOR, CEL_OUTLINE_PIXELS, createCelGradient } from './cel-shading';
import {
  PLUSH_ART, PLUSH_TREE, createContactShadowTexture, createPileTexture, makeFeltMaterial,
  makeFurBrush, makeFurCards, makeFurMaterial, plushShapes,
} from './style-plush';
import { modsKey, type TuneType } from './warehouse';
import { isMainBattleTank, VEHICLES, type MainBattleTankKind, type Vehicle, type VehicleFragment, type VehicleKind } from './vehicles';

const tilt = Math.SQRT1_2;
function gableGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -.5,-.5,.5, .5,-.5,.5, 0,.5,.5,
    -.5,-.5,-.5, 0,.5,-.5, .5,-.5,-.5,
  ],3));
  geometry.computeVertexNormals();
  return geometry;
}
function roofSlopeGeometry(side: -1 | 1) {
  const geometry = new THREE.BufferGeometry();
  const positions = side < 0 ? [
    -.5,-.5,.5, 0,.5,.5, 0,.5,-.5,
    -.5,-.5,.5, 0,.5,-.5, -.5,-.5,-.5,
  ] : [
    0,.5,.5, .5,-.5,.5, .5,-.5,-.5,
    0,.5,.5, .5,-.5,-.5, 0,.5,-.5,
  ];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.computeVertexNormals();
  return geometry;
}
function chestLidGeometry() {
  const section = new THREE.Shape();
  section.moveTo(-.5, -.5);
  for (let i = 1; i <= 8; i++) {
    const angle = Math.PI * (1 - i / 8);
    section.lineTo(.5 * Math.cos(angle), Math.sin(angle) - .5);
  }
  section.closePath();
  return new THREE.ExtrudeGeometry(section, { depth: 1, bevelEnabled: false })
    .translate(0, 0, -.5).rotateY(Math.PI / 2);
}
function hangarRoofGeometry() {
  const positions: number[] = [];
  const segments = 8;
  for (let i = 0; i < segments; i++) {
    const a = i / segments, b = (i + 1) / segments;
    const ax = a - .5, bx = b - .5;
    const ay = Math.sin(a * Math.PI) - .5, by = Math.sin(b * Math.PI) - .5;
    positions.push(ax,ay,.5, bx,by,.5, bx,by,-.5, ax,ay,.5, bx,by,-.5, ax,ay,-.5);
    positions.push(ax,-.5,.5, bx,-.5,.5, bx,by,.5, ax,-.5,.5, bx,by,.5, ax,ay,.5);
    positions.push(bx,-.5,-.5, ax,-.5,-.5, ax,ay,-.5, bx,-.5,-.5, ax,ay,-.5, bx,by,-.5);
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roof.computeVertexNormals();
  return roof;
}

// Coordinates follow the 2D sprites: negative length is the nose.
function aircraftPanel(points: [number, number][], thickness: number, vertical = false) {
  const outline = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  outline.closePath();
  const panel = new THREE.ExtrudeGeometry(outline, { depth: thickness, bevelEnabled: false });
  panel.translate(0, 0, -thickness / 2);
  return vertical ? panel.rotateY(-Math.PI / 2) : panel.rotateX(Math.PI / 2);
}

function aircraftHull(stations: [number, number][]) {
  return new THREE.LatheGeometry(stations.map(([length, radius]) => new THREE.Vector2(radius, length)), 16)
    .rotateX(Math.PI / 2);
}

function brokenWing(transport: boolean, side: number) {
  const outline: [number, number][] = transport
    ? [[17,-23],[39,-23],[82,-17],[86,-14],[84,0],[39,10],[15,11],[22,5],[16,-2],[24,-10]]
    : [[15,-8],[18,-8],[58,22],[57,31],[20,23],[13,24],[22,16],[15,10],[20,3]];
  return aircraftPanel(outline.map(([x, y]) => [(x - (transport ? 52 : 35)) * side, y]), transport ? 5 : 3);
}
type BoatVertex = [number, number, number];
// A shared perimeter keeps the rim of the hull flush with the open cockpit.
const BOAT_OUTLINE: [number, number][] = [
  [0, -.5], [.26, -.37], [.44, -.18], [.5, 0], [.43, .18], [.26, .37],
  [0, .5], [-.26, .37], [-.43, .18], [-.5, 0], [-.44, -.18], [-.26, -.37],
];
const boatOpening = () => BOAT_OUTLINE.map(([x, z]): BoatVertex => [x * .84, .39, z * .9]);

function boatHullGeometry() {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const triangle = (a: BoatVertex, b: BoatVertex, c: BoatVertex) => {
    positions.push(...a, ...b, ...c, ...c, ...b, ...a);
  };
  const quad = (a: BoatVertex, b: BoatVertex, c: BoatVertex, d: BoatVertex) => {
    triangle(a, b, c); triangle(a, c, d);
  };
  // Double-ended perimeter: pointed bow and stern, broad amidships.
  const rim = BOAT_OUTLINE.map(([x, z]): BoatVertex => [x, .39, z]);
  const innerRim = boatOpening();
  const keel = BOAT_OUTLINE.map(([x, z]): BoatVertex => [x * .16, -.5, z * .92]);
  for (let i = 0; i < rim.length; i++) {
    const next = (i + 1) % rim.length;
    quad(rim[i], keel[i], keel[next], rim[next]);
    quad(rim[i], rim[next], innerRim[next], innerRim[i]);
  }
  const keelCenter: BoatVertex = [0, -.5, 0];
  for (let i = 0; i < keel.length; i++) triangle(keelCenter, keel[i], keel[(i + 1) % keel.length]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function boatInteriorGeometry() {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const triangle = (a: BoatVertex, b: BoatVertex, c: BoatVertex) => {
    positions.push(...a, ...b, ...c, ...c, ...b, ...a);
  };
  const quad = (a: BoatVertex, b: BoatVertex, c: BoatVertex, d: BoatVertex) => {
    triangle(a, b, c); triangle(a, c, d);
  };
  const opening = boatOpening();
  const floor = BOAT_OUTLINE.map(([x, z]): BoatVertex => [x * .43, -.16, z * .55]);
  for (let i = 0; i < opening.length; i++) {
    const next = (i + 1) % opening.length;
    quad(opening[i], floor[i], floor[next], opening[next]);
  }
  const floorCenter: BoatVertex = [0, -.16, 0];
  for (let i = 0; i < floor.length; i++) triangle(floorCenter, floor[i], floor[(i + 1) % floor.length]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function flameGeometry() {
  const points = [[.22, -.5], [.48, -.32], [.33, -.02], [.19, .22], [.075, .39], [0, .5]];
  const mesh = new THREE.LatheGeometry(points.map(([radius, height]) => new THREE.Vector2(radius, height)), 7);
  const vertices = mesh.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const height = vertices.getY(i) + .5;
    vertices.setX(i, vertices.getX(i) + .32 * height * height);
  }
  mesh.computeVertexNormals();
  return mesh;
}

function groundPatchGeometry() {
  const mesh = new THREE.CircleGeometry(.5, 32).rotateX(-Math.PI / 2);
  const vertices = mesh.getAttribute('position');
  for (let i = 1; i < vertices.count; i++) {
    const a = Math.atan2(vertices.getZ(i), vertices.getX(i));
    const radius = .92 + Math.sin(a * 5) * .055 + Math.cos(a * 9) * .025;
    vertices.setXYZ(i, vertices.getX(i) * radius, 0, vertices.getZ(i) * radius);
  }
  return mesh;
}

function mushroomCap(profile: [number, number][]) {
  return new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 10);
}

function tankArmorGeometry() {
  const mesh = new THREE.BoxGeometry(1, 1, 1);
  const vertices = mesh.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getY(i) < 0) continue;
    vertices.setX(i, vertices.getX(i) * .74 + .085);
    vertices.setZ(i, vertices.getZ(i) * .76);
  }
  mesh.computeVertexNormals();
  return mesh;
}

function tankTrackGeometry() {
  const section = new THREE.Shape();
  section.moveTo(-.5, -.13);
  section.lineTo(-.40, -.5);
  section.lineTo(.41, -.5);
  section.lineTo(.5, -.16);
  section.lineTo(.5, .24);
  section.lineTo(.40, .5);
  section.lineTo(-.38, .5);
  section.lineTo(-.5, .22);
  section.closePath();
  return new THREE.ExtrudeGeometry(section, { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
}

function amphibiousHullGeometry(bowWidth: number, bowSlope: number) {
  const mesh = new THREE.BoxGeometry(1, 1, 1);
  const vertices = mesh.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const bow = vertices.getX(i) < 0, top = vertices.getY(i) > 0;
    vertices.setX(i, bow ? (top ? -.5 : -.5 + bowSlope) : (top ? .5 : .43));
    vertices.setZ(i, vertices.getZ(i) * (bow ? bowWidth : 1) * (top ? 1 : .78));
  }
  mesh.computeVertexNormals();
  return mesh;
}

const ARCH_STONES = 11;
function archStoneGeometry() {
  const halfAngle = Math.PI / ARCH_STONES / 2 - .007;
  const section = new THREE.Shape();
  section.moveTo(-Math.sin(halfAngle), Math.cos(halfAngle));
  section.lineTo(0, 1);
  section.lineTo(Math.sin(halfAngle), Math.cos(halfAngle));
  const inner = .72;
  section.lineTo(inner * Math.sin(halfAngle), inner * Math.cos(halfAngle));
  section.lineTo(0, inner);
  section.lineTo(-inner * Math.sin(halfAngle), inner * Math.cos(halfAngle));
  section.closePath();
  return new THREE.ExtrudeGeometry(section, { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
}

function archSpandrelGeometry() {
  const sides = [-1, 1].map(side => {
    const section = new THREE.Shape();
    section.moveTo(side * 1.34, 0);
    for (let i = 0; i <= ARCH_STONES; i++) {
      const angle = i * Math.PI / (2 * ARCH_STONES);
      section.lineTo(side * .97 * Math.cos(angle), .97 * Math.sin(angle));
    }
    section.lineTo(0, 1.01);
    section.lineTo(side * 1.34, 1.01);
    section.closePath();
    return section;
  });
  return new THREE.ExtrudeGeometry(sides, { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
}

function flutedColumnGeometry() {
  const column = new THREE.LatheGeometry([new THREE.Vector2(.50, -.5), new THREE.Vector2(.41, .5)], 48);
  const vertices = column.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i);
    const flute = .96 + Math.cos(Math.atan2(z, x) * 12) * .04;
    vertices.setXYZ(i, x * flute, vertices.getY(i), z * flute);
  }
  column.computeVertexNormals();
  return column;
}

function projectileGeometry(): Record<ProjectileShape, THREE.BufferGeometry> {
  const shapes = {} as Record<ProjectileShape, THREE.BufferGeometry>;
  for (const shape of Object.keys(PROJECTILES) as ProjectileShape[]) {
    shapes[shape] = shape === 'sphere' || shape === 'oval'
      ? new THREE.SphereGeometry(.5, 14, 10)
      : aircraftPanel(PROJECTILES[shape].outline, 1);
  }
  return shapes;
}

const baseGeometry = () => ({
  ...projectileGeometry(),
  ...plushShapes(),
  block: new THREE.BoxGeometry(1,1,1),
  round: new THREE.SphereGeometry(.5,12,8),
  /** M1：主角头身用的细分球，描边和明暗过渡更圆润。 */
  smooth: new THREE.SphereGeometry(.5,20,14),
  drum: new THREE.CylinderGeometry(.5,.5,1,12),
  horizontalDrum: new THREE.CylinderGeometry(.5,.5,1,12).rotateX(Math.PI / 2),
  crown: new THREE.IcosahedronGeometry(.5,0),
  pine: new THREE.ConeGeometry(.5, 1, 7),
  archStone: archStoneGeometry(),
  archSpandrel: archSpandrelGeometry(),
  flutedColumn: flutedColumnGeometry(),
  fountainBowl: new THREE.LatheGeometry([[0, -.5], [.23, -.5], [.33, -.34], [.46, .02], [.5, .32],
    [.50, .5], [.45, .5], [.445, .32], [.40, .10], [.18, -.24], [0, -.24]]
    .map(([r,y]) => new THREE.Vector2(r,y)), 24),
  mushroomDome: mushroomCap([[0, -.5], [.39, -.5], [.5, -.28], [.43, .12], [.27, .41], [0, .5]]),
  mushroomBell: mushroomCap([[0, -.5], [.5, -.5], [.43, -.33], [.31, .19], [.17, .43], [0, .5]]),
  mushroomShelf: mushroomCap([[0, -.48], [.38, -.47], [.5, -.23], [.47, .08], [.32, .22], [.16, .5], [0, .39]]),
  tankArmor: tankArmorGeometry(),
  tankTrack: tankTrackGeometry(),
  tankWheel: new THREE.CylinderGeometry(.5, .5, 1, 10).rotateX(Math.PI / 2),
  truckTire: new THREE.CylinderGeometry(.5, .5, 1, 12).rotateZ(Math.PI / 2),
  tankBarrel: new THREE.CylinderGeometry(.5, .5, 1, 8).rotateZ(Math.PI / 2),
  aavHull: amphibiousHullGeometry(.93, .15),
  btrHull: amphibiousHullGeometry(.64, .23),
  ring: new THREE.TorusGeometry(.5,.012,5,56).rotateX(-Math.PI/2),
  flame: flameGeometry(),
  groundPatch: groundPatchGeometry(),
  chestLid: chestLidGeometry(),
  hangarRoof: hangarRoofGeometry(),
  gable: gableGeometry(),
  roofLeft: roofSlopeGeometry(-1),
  roofRight: roofSlopeGeometry(1),
  boatHull: boatHullGeometry(),
  boatInterior: boatInteriorGeometry(),
  fighterHull: aircraftHull([[-60,0],[-53,3],[-36,8],[-15,10],[3,11],[37,8],[53,5],[53,0]]),
  fighterGlove: aircraftPanel([[0,-22],[14,-19],[28,-3],[24,28],[16,43],[-16,43],[-24,28],[-28,-3],[-14,-19]], 3.8),
  fighterWing: aircraftPanel([[0,-10],[18,-8],[58,22],[57,31],[20,23],[0,26],[-20,23],[-57,31],[-58,22],[-18,-8]], 3),
  fighterWingLeft: brokenWing(false, -1),
  fighterWingRight: brokenWing(false, 1),
  fighterWingRoot: aircraftPanel([[0,-10],[15,-8],[20,3],[15,10],[22,16],[13,24],[0,26],[-13,24],[-22,16],[-15,10],[-20,3],[-15,-8]], 3),
  fighterTail: aircraftPanel([[0,34],[10,33],[31,50],[29,54],[9,49],[0,47],[-9,49],[-29,54],[-31,50],[-10,33]], 2.6),
  fighterFin: aircraftPanel([[32,0],[53,0],[48,17],[39,17]], 2.9, true),
  cargoHull: aircraftHull([[-81,0],[-77,8],[-65,14],[-48,17],[34,17],[55,14],[73,8],[81,3],[81,0]]),
  cargoWing: aircraftPanel([[0,-24],[39,-23],[82,-17],[86,-14],[84,0],[39,10],[0,12],[-39,10],[-84,0],[-86,-14],[-82,-17],[-39,-23]], 5),
  cargoWingLeft: brokenWing(true, -1),
  cargoWingRight: brokenWing(true, 1),
  cargoWingRoot: aircraftPanel([[0,-24],[17,-23],[24,-10],[16,-2],[22,5],[15,11],[0,12],[-15,11],[-22,5],[-16,-2],[-24,-10],[-17,-23]], 5),
  cargoTail: aircraftPanel([[0,53],[15,54],[39,66],[38,73],[0,68],[-38,73],[-39,66],[-15,54]], 3.4),
  cargoFin: aircraftPanel([[45,0],[77,0],[69,28],[59,28]], 4, true),
  /** Upright glow volume for fixtures and existing telegraphs. */
  disc: new THREE.CylinderGeometry(.5,.5,1,20).rotateX(-Math.PI/2),
});
/** 绒毛卡片几何：只给树冠和角色身体做，轮廓才真正“炸毛”。 */
function geometry() {
  const shapes = baseGeometry();
  return {
    ...shapes,
    canopyFur: makeFurCards(shapes.plushCanopy, 820),
    duckFur: makeFurCards(shapes.plushRound, 260),
  };
}
type Shape = keyof ReturnType<typeof geometry>;

/**
 * 基础形体 → 毛绒形体的全局映射。所有方块走大圆角盒，球/柱走更圆润的细分，
 * 树冠走“上窄下宽”的梨形球，松树走圆钝锥体。
 */
const PLUSH_SHAPE_MAP: Partial<Record<string, Shape>> = {
  block: 'plushBlock',
  drum: 'plushDrum',
  horizontalDrum: 'plushHorizontalDrum',
  round: 'plushRound',
  smooth: 'plushRound',
  crown: 'plushCanopy',
  pine: 'plushCone',
};

/** 角色模型的显示倍率（只影响画面，不影响碰撞与命中）。 */
const ACTOR_VISUAL_SCALE = 1.3;
const ACTOR_VISUAL_SCALE_BOSS = 1.2;
/** L3：角色外轮廓粗细（像素）。场景物件仍是 CEL_OUTLINE_PIXELS。 */
const ACTOR_OUTLINE_PIXELS = 2.0;

/** M3：技能残留贴花（GPT-01b 生成的 128² 透明 PNG，打包时内联）。 */
type DecalKind = 'crack' | 'crater' | 'nest' | 'anchor';
const DECAL_URLS: Record<DecalKind, string> = {
  crack: new URL('../assets/decals/decal-crack.png', import.meta.url).href,
  crater: new URL('../assets/decals/decal-crater.png', import.meta.url).href,
  nest: new URL('../assets/decals/decal-nest.png', import.meta.url).href,
  anchor: new URL('../assets/decals/decal-anchor.png', import.meta.url).href,
};
interface GroundDecal { kind: DecalKind; x: number; y: number; size: number; rot: number; t: number; life: number; tint: string; alpha: number }
interface ImpactFx { x: number; y: number; r: number; t: number; color: string }
/** M3：每个 BOSS 的预警配色。warn 主色，accent 高光，dark 地面暗部，tint 贴花染色。 */
const BOSS_THEME: Record<string, { warn: string; accent: string; dark: string; tint: string }> = {
  goose:        { warn: '#ff9c61', accent: '#ffd36a', dark: '#6b4524', tint: '#ffffff' },
  harborBoss:   { warn: '#3d8fc4', accent: '#d7a64a', dark: '#1d3f5c', tint: '#c9d8e6' },
  foundryBoss:  { warn: '#ff7a2a', accent: '#ffc85a', dark: '#4a2016', tint: '#e0a080' },
  broodQueen:   { warn: '#a7c75a', accent: '#efe6c8', dark: '#4a4522', tint: '#d6dcb0' },
  frostMarshal: { warn: '#7fd8ef', accent: '#e8f8ff', dark: '#2a5f7a', tint: '#d8f0ff' },
  ironGuard:    { warn: '#a9b4bf', accent: '#ff6a4a', dark: '#3a4048', tint: '#c8ccd0' },
  duckKing:     { warn: '#ffcc4a', accent: '#fff0b0', dark: '#6a4a10', tint: '#f0e0b0' },
};
const DEFAULT_THEME = { warn: '#ff9c61', accent: '#ffd36a', dark: '#5a3a24', tint: '#ffffff' };

/** 角色动作输入：全部来自游戏已有状态，渲染端只读。 */
interface BirdMotion {
  /** 用来记住该角色上一帧朝向的对象（玩家或敌人本身）。 */
  key: object;
  vx: number; vy: number;
  /** 开火后坐量，开枪瞬间等于武器 kick，随后快速衰减。 */
  kick: number;
  /** 受击闪白强度，0–1。 */
  hit: number;
  /** 翻滚进度 0–1；不在翻滚时为 -1。 */
  rollP: number; rollDx: number; rollDy: number;
  /** M3：冲锋起跑蓄力 0–1，身体下蹲。 */
  crouch?: number;
  /** M2：BOSS 阶段（0/1）与变身演出剩余比例（1→0，持续 0.6 秒）。 */
  phase?: number;
  transform?: number;
  /** D：击杀倒地进度 0–1，身体以脚为支点朝 rollDx/rollDy 方向倒下。 */
  fall?: number;
  celebration?: { kind: Game['extractCelebration']; time: number; height: number };
}
/** D：击杀后的表现层残影（敌人已从逻辑里移除，这里只画它被击退、倒地、淡出）。 */
type DeathGhost = { e: Enemy; x: number; y: number; dx: number; dy: number; t: number; walk: number };
const HIT_STOP_MS = 40;
type Batch = { mesh: THREE.InstancedMesh; outline?: THREE.InstancedMesh; used: number };

/** 串联两个 onBeforeCompile：毛毡着色器先跑，货架标记后跑。 */
function chainShaders(
  first: THREE.Material['onBeforeCompile'],
  second: THREE.Material['onBeforeCompile'],
) {
  return function (this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) {
    first?.call(this, shader, renderer);
    second?.call(this, shader, renderer);
  };
}

const MUSHROOM_VARIANTS = [
  ['mushroomDome', '#ce6249', '#e5b594', .63],
  ['mushroomBell', '#bf8946', '#edcb86', .86],
  ['mushroomShelf', '#9370a6', '#cea5ca', .43],
] as const;
const CEDAR_COLORS = ['#31554f', '#3d655d', '#527b71', '#689083'] as const;

const SCENE_BG: Record<string,string> = {
  island: '#435d3e', harbor: '#294f57', foundry: '#5c352f',
  hatchery: '#46552b', outpost: '#476a78', mausoleum: '#48394f',
  airbase: '#454b3a', vehicleRange: '#50523a',
};
// Roofs keep the wall's hue; a small linear-light value reduction separates the planes.
const CARGO_FINISHES = [
  { body: '#29648a', rib: '#477fa0', frame: '#24475e' },
  { body: '#993f37', rib: '#bd6454', frame: '#663934' },
  { body: '#477152', rib: '#6b9565', frame: '#354e3b' },
  { body: '#997140', rib: '#bf965b', frame: '#665137' },
] as const;
const FENCE_COLORS: Record<RaidMapId, [string, string]> = {
  island: ['#9c835d', '#ad9166'], harbor: ['#566f70', '#91a8a2'],
  foundry: ['#6c5550', '#a36a50'], hatchery: ['#6c6545', '#a58b59'],
  outpost: ['#687c83', '#aebfc2'], airbase: ['#5b6661', '#9da69d'],
  mausoleum: ['#71685d', '#b49b70'],
  vehicleRange: ['#63705d', '#9f9a7d'],
};

type ModelPart = (shape: Shape, dx: number, dy: number, z: number, w: number, h: number,
  d: number, color: string, pitch?: number, opacity?: number, roll?: number) => void;

const VEHICLE_MODEL: Record<VehicleKind, SceneryProp['kind']> = {
  tank: 'outpost_tank', range_t90: 'range_t90', range_leopard2: 'range_leopard2',
  range_challenger2: 'range_challenger2', range_type99: 'range_type99', range_k2: 'range_k2',
  aav: 'outpost_aav', btr: 'outpost_btr', fighter: 'fighter_jet',
  transport: 'transport_plane', howitzer: 'range_howitzer', antiair: 'range_antiair',
  pickupF150: 'drive_f150', pickupSilverado: 'drive_silverado',
  sedanCrownVic: 'drive_crown_vic', sedanCharger: 'drive_charger',
};

// Main garment, trim and body proportions. The head keeps its feather color.
const BOSS_OUTFITS: Partial<Record<Enemy['type'], {
  coat: string; trim: string; length: number; width: number; height: number;
}>> = {
  goose:        { coat: '#294736', trim: '#87723b', length: 2.14, width: 1.64, height: 1.62 },
  harborBoss:   { coat: '#254963', trim: '#326d7b', length: 2.48, width: 2.12, height: 1.82 },
  foundryBoss:  { coat: '#64332a', trim: '#a65b31', length: 2.72, width: 2.32, height: 1.92 },
  broodQueen:   { coat: '#536f39', trim: '#86964c', length: 2.31, width: 1.81, height: 1.28 },
  frostMarshal: { coat: '#3e647b', trim: '#81afba', length: 1.98, width: 1.60, height: 1.71 },
  ironGuard:    { coat: '#38252b', trim: '#8d302a', length: 2.33, width: 1.98, height: 1.66 },
  duckKing:     { coat: '#5b366d', trim: '#97713c', length: 2.24, width: 1.73, height: 1.73 },
  flameAce:     { coat: '#643326', trim: '#c65d32', length: 1.91, width: 1.42, height: 1.46 },
  radarWarden:  { coat: '#315364', trim: '#66939e', length: 2.08, width: 1.63, height: 1.62 },
};

// The two rack surfaces use signs in their instance colors as flags. This
// keeps the mesh and bright shelf edge in the existing block draw batch.
function applyRackSurfaces(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRackSurface;')
    .replace('#include <color_vertex>', `#include <color_vertex>
      vRackSurface = position;
      #ifdef USE_INSTANCING_COLOR
        if (instanceColor.r < 0.0) {
          vRackSurface.xy *= vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        }
      #endif
    `);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRackSurface;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (diffuseColor.r < 0.0) {
        diffuseColor.r = -diffuseColor.r;
        vec2 cell = abs(fract(vec2(vRackSurface.x + vRackSurface.y, vRackSurface.x - vRackSurface.y) * .16) - .5);
        diffuseColor.rgb *= mix(.55, 1.0, smoothstep(.055, .15, min(cell.x, cell.y)));
      }
      if (diffuseColor.g < 0.0) {
        diffuseColor.g = -diffuseColor.g;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.57, .66, .69), step(.32, vRackSurface.z));
      }
    `);
}

/**
 * 路障斜纹板：整块板面画进一张 canvas，再贴到板子正面。
 * 斜纹靠贴图裁切天然被板面边界截断，不会再像台阶块那样溢出板外。
 */
let barricadeBoardTexture: THREE.CanvasTexture | undefined;
function barricadeBoard() {
  if (barricadeBoardTexture) return barricadeBoardTexture;
  const W = 512, H = 213, px = W / 44.6;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('barricade board: no 2d context');
  ctx.fillStyle = '#2b3339';
  ctx.fillRect(0, 0, W, H);
  // 45° 黄黑斜纹：带宽 5.8、周期 11.6 个世界单位，按板面尺寸换算后才是真正的 45°
  const band = 5.8 * px, period = 11.6 * px;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 4);
  // 竖面比顶面吃光少，贴图里的黄要比 BARRIER_FINISH.yellow 亮一档才不至于发浊
  ctx.fillStyle = '#ffdd58';
  for (let i = -5; i <= 5; i++) ctx.fillRect(i * period - band / 2, -H * 2, band, H * 4);
  ctx.restore();
  // 面漆质感：上沿高光、下沿压暗、几道刮痕，别让它看起来像一张纯色贴纸
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,255,255,.12)');
  sheen.addColorStop(.24, 'rgba(255,255,255,0)');
  sheen.addColorStop(.8, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,.2)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,.11)';
  ctx.lineWidth = 1.7;
  for (const [x0, y0, x1, y1] of [[36, 184, 98, 152], [148, 46, 206, 33], [330, 197, 404, 170], [428, 62, 472, 45]]) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,0,0,.22)';
  ctx.lineWidth = 2.4;
  for (const [x0, y0, x1, y1] of [[188, 170, 214, 160], [404, 96, 428, 88]]) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  barricadeBoardTexture = texture;
  return texture;
}

export class WorldRenderer3D {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1,1,1,-1,1,9000);
  private shapes = geometry();
  private celGradient = createCelGradient();
  private material = new THREE.MeshToonMaterial({gradientMap:this.celGradient});
  private batches = new Map<string,Batch>();
  private translucent = new Map<number,THREE.MeshToonMaterial>();
  private blockMaterials = new Map<number, THREE.MeshToonMaterial>();
  /** 毛绒风格：毛毡材质（按缝线类型分三桶）+ 绒毛卡片材质。 */
  private feltPlainMaterials = new Map<number, THREE.Material>();
  private feltSeamMaterials = new Map<number, THREE.Material>();
  private furMaterials = new Map<number, THREE.Material>();
  private pileTexture = createPileTexture();
  private furBrush = makeFurBrush();
  private outlineMaterial = new THREE.MeshToonMaterial({
    color:CEL_OUTLINE_COLOR, side:THREE.BackSide, depthWrite:false,
    gradientMap:this.celGradient,
  });
  /** L3：角色专用的粗描边（只画外轮廓，其他物件仍用 CEL_OUTLINE_PIXELS）。 */
  private actorOutlineMaterial = new THREE.MeshToonMaterial({
    color:CEL_OUTLINE_COLOR, side:THREE.BackSide, depthWrite:false,
    gradientMap:this.celGradient,
  });
  /** 路障斜纹板：每帧重建的一小批竖立贴图面（整块板面一张贴图，不用台阶块拼斜纹）。 */
  private marks?: { mesh: THREE.InstancedMesh; used: number };
  private marksBroken = false;
  // M3：地面贴花与落地冲击（只在渲染端记录，不回写游戏状态）。
  private decalMeshes = new Map<DecalKind, { mesh: THREE.InstancedMesh; alpha: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute; used: number; ready: boolean }>();
  private decals: GroundDecal[] = [];
  private impacts: ImpactFx[] = [];
  private castMemory = new WeakMap<object, { special: string | null; skill: string | null; echo: number }>();
  private mapId = '';
  /** M3：渲染端镜头抖动（只动画面相机，不动 g.cam，也不影响瞄准换算）。 */
  private shake = 0;
  // M2：BOSS 阶段变化记录与变身时飞出的护甲碎片（渲染端粒子）。
  private phaseMemory = new WeakMap<object, { phase: number; t: number }>();
  private shards: { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; color: string; size: number; spin: number }[] = [];
  private outlineResolution = new THREE.Vector2(1,1);
  /** Emissive glow batches (fire, sparks, telegraphs) drawn with additive blending. */
  private glowBatches = new Map<string,Batch>();
  private glowMaterial = new THREE.MeshBasicMaterial({transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false});
  private glowOpacities = new Map<number,THREE.MeshBasicMaterial>();
  private colors = new Map<string,THREE.Color>();
  /** 每种武器一个 InstancedMesh：合并枪模几何，按武器 id 批渲染。 */
  private gunBatches = new Map<string,{mesh:THREE.InstancedMesh;outline:THREE.InstancedMesh;muzzle:THREE.Vector3;used:number}>();
  private gunMat = gunMaterial();
  private actorAlpha = 1;
  // D：顿帧 / 击杀击退 / 受伤红边，全部只在表现层。
  private hitStopUntil = 0;
  private hitStopReady = 0;
  private lastEnemies: Enemy[] = [];
  private ghosts: DeathGhost[] = [];
  private hitHold = new WeakMap<object, { flash: number; until: number; x: number; y: number; walk: number }>();
  private lastHurtT = 0;
  /** 空袭载具是哪只 BOSS 派的（用航线终点匹配 BOSS 的 lines 得出，只做一次）。 */
  private strikeOwner = new WeakMap<object, string>();
  /** 前摇期间记下每只 BOSS 的航线（bossNew 结算后会清空 lines，载具出生时就查不到了）。 */
  private recentLines: { e: Enemy; lines: readonly { x1: number; y1: number }[] }[] = [];
  private hurtGlow = 0;
  private hurtScene = new THREE.Scene();
  private hurtCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private hurtMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: 'uniform float uAlpha; varying vec2 vUv; void main(){ vec2 q=abs(vUv*2.-1.); float e=max(smoothstep(.78,1.,q.x),smoothstep(.7,1.,q.y)); e=max(e*e,smoothstep(1.05,1.42,length(q))); gl_FragColor=vec4(.86,.08,.06,e*uAlpha); }',
    transparent: true, depthTest: false, depthWrite: false,
  });
  /** 角色动作的渲染端状态：上一帧身体朝向、随机相位，均按角色对象弱引用保存。 */
  private bodyYaw = new WeakMap<object, number>();
  private actorSeed = new WeakMap<object, number>();
  private tintCache = new Map<string, string>();
  private bodyQ = new THREE.Quaternion();
  private bodyQ2 = new THREE.Quaternion();
  private bodyAxis = new THREE.Vector3();
  private bodyV = new THREE.Vector3();
  private frameDt = 1 / 60;
  private transform = new THREE.Object3D();
  private fragmentRotation = new THREE.Quaternion();
  private fragmentEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private fragmentOffset = new THREE.Vector3();
  private color = new THREE.Color();
  private width = 1;
  private height = 1;
  private terrain?: ReturnType<typeof createTerrain>;
  private map?: Game['map'];
  private animT = 0;
  /** 接触阴影贴花：建筑、树木、角色、箱子脚下共用一批柔和暗部。 */
  private shadowMesh?: THREE.InstancedMesh;
  private shadowAlpha?: THREE.InstancedBufferAttribute;
  private shadowUsed = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:false, powerPreference:'high-performance' });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.75));
    this.gl.getDrawingBufferSize(this.outlineResolution);
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.gl.toneMappingExposure = 1;
    const hurtQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.hurtMat);
    hurtQuad.frustumCulled = false;
    this.hurtScene.add(hurtQuad);
    const outlineShader = (pixels: number, depthBias = 0) => (shader: THREE.WebGLProgramParametersWithUniforms) => {
      shader.uniforms.outlineResolution = {value:this.outlineResolution};
      shader.uniforms.outlinePixels = {value:pixels};
      shader.uniforms.outlineDepthBias = {value:depthBias};
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 outlineResolution;\nuniform float outlinePixels;\nuniform float outlineDepthBias;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec3 outlineViewNormal = normalize(mat3(modelViewMatrix * instanceMatrix) * objectNormal);
          vec2 outlineDirection = normalize(outlineViewNormal.xy);
          if (dot(outlineDirection, outlineDirection) > 0.0) {
            gl_Position.xy += outlineDirection * (outlinePixels * 2.0 / outlineResolution) * gl_Position.w;
          }
          gl_Position.z -= outlineDepthBias * gl_Position.w;`);
    };
    this.outlineMaterial.onBeforeCompile = outlineShader(CEL_OUTLINE_PIXELS);
    // 45° 俯视下，角色下沿外侧的地面比角色边缘离镜头更近，会把外壳挡掉，所以角色描边整体朝镜头提前约 48 个世界单位。
    // 代价：角色站在矮墙后 48 单位以内时，轮廓会压在墙上，可当作“透视提示”接受。
    this.actorOutlineMaterial.onBeforeCompile = outlineShader(ACTOR_OUTLINE_PIXELS, 48 * 2 / (this.camera.far - this.camera.near));
    this.initDecals();
    this.scene.background = new THREE.Color(SCENE_BG.island);
    // 毛绒质感：强天光把暗部托起来（棉花是透光的），主光偏暖但不刺眼。
    this.scene.add(new THREE.HemisphereLight('#fff4e0', '#9a8f7a', 2.1));
    const sun = new THREE.DirectionalLight('#ffeed0', 1.35);
    sun.position.set(-350,650,300); this.scene.add(sun);
  }

  resize(width: number,height: number) {
    this.width = Math.max(1,width); this.height = Math.max(1,height);
    this.gl.setSize(this.width,this.height,false);
    this.outlineResolution.set(this.width * this.gl.getPixelRatio(),this.height * this.gl.getPixelRatio());
  }

  contextLost() {
    return this.gl.getContext().isContextLost();
  }

  screenToWorld(g: Game,sx: number,sy: number) {
    const c = g.cam;
    return {x:c.x+c.kx+(sx-this.width/2-c.sx)/c.zoom, y:c.y+c.ky+(sy-this.height/2-c.sy)/(c.zoom*tilt)};
  }

  worldToScreen(g: Game,x: number,y: number,height=0) {
    const c=g.cam;
    return {x:this.width/2+c.sx+(x-c.x-c.kx)*c.zoom, y:this.height/2+c.sy+(y-height-c.y-c.ky)*c.zoom*tilt};
  }

  private removeTerrain() {
    if (!this.terrain) return;
    this.scene.remove(this.terrain);
    this.terrain.geometry.dispose(); this.terrain.material.map?.dispose(); this.terrain.material.dispose();
  }

  /** Acquire (or grow) an instanced batch for shape+opacity in the given bucket. */
  private batchFor(buckets: Map<string,Batch>, materials: Map<number,THREE.Material>, makeMaterial: () => THREE.Material,
    shape: Shape, opacity: number, renderOrder = 0, outlined = opacity >= 1, outlineMaterial = this.outlineMaterial, keySuffix = ''): Batch {
    const key = `${shape}|${opacity}|${renderOrder}${keySuffix}`;
    let batch=buckets.get(key);
    if (!batch || batch.used === batch.mesh.instanceMatrix.count) {
      let material=materials.get(opacity);
      if(!material) {
        material=makeMaterial(); materials.set(opacity,material);
      }
      const mesh = new THREE.InstancedMesh(this.shapes[shape],material,batch ? batch.used*2 : 128);
      mesh.frustumCulled = false;
      mesh.renderOrder = renderOrder;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const outline = outlined ? new THREE.InstancedMesh(this.shapes[shape],outlineMaterial,batch ? batch.used*2 : 128) : undefined;
      if (outline) {
        outline.frustumCulled = false;
        outline.renderOrder = renderOrder - .5;
        outline.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      }
      if(batch) {
        (mesh.instanceMatrix.array as Float32Array).set(batch.mesh.instanceMatrix.array);
        mesh.setColorAt(0,this.color);
        (mesh.instanceColor!.array as Float32Array).set(batch.mesh.instanceColor!.array);
        this.scene.remove(batch.mesh); batch.mesh.dispose();
        if (batch.outline) {
          (outline!.instanceMatrix.array as Float32Array).set(batch.outline.instanceMatrix.array);
          this.scene.remove(batch.outline); batch.outline.dispose();
        }
      }
      batch = {mesh,outline,used:batch?.used ?? 0}; buckets.set(key,batch);
      if (outline) this.scene.add(outline);
      this.scene.add(mesh);
    }
    return batch;
  }

  /** 竖立在板面上的贴图面：平面法线朝南（+y），尺寸按世界单位给。 */
  private stampMark(x: number, y: number, z: number, w: number, h: number, angle: number) {
    if (this.marksBroken) return;
    if (!this.marks) {
      let material: THREE.Material;
      try {
        material = new THREE.MeshBasicMaterial({ map: barricadeBoard(), toneMapped: false });
      } catch {
        this.marksBroken = true;
        return; // 取不到 2d canvas（小游戏某些环境）时退回纯色板面，不阻塞渲染
      }
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, 24);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      this.marks = { mesh, used: 0 };
    }
    const marks = this.marks;
    if (marks.used >= marks.mesh.instanceMatrix.count) return;
    this.transform.position.set(x, z, y);
    this.transform.scale.set(w, h, 1);
    this.transform.rotation.set(0, -angle, 0);
    this.transform.updateMatrix();
    marks.mesh.setMatrixAt(marks.used++, this.transform.matrix);
  }

  /** 程序化接触阴影：在物体落地点铺一片柔和暗部，消除“悬空贴图”感。 */
  private softShadow(x: number, y: number, w: number, d: number, alpha = .42, angle = 0, offsetX = 2, offsetY = 3) {
    if (!this.shadowMesh) {
      const capacity = 2048;
      const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aShadowAlpha', alphaAttr);
      const material = new THREE.ShaderMaterial({
        uniforms: { map: { value: createContactShadowTexture() } },
        vertexShader: `attribute float aShadowAlpha; varying vec2 vShadowUv; varying float vShadowAlpha;
          void main() { vShadowUv = uv; vShadowAlpha = aShadowAlpha;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform sampler2D map; varying vec2 vShadowUv; varying float vShadowAlpha;
          void main() { float a = texture2D(map, vShadowUv).a * vShadowAlpha;
            if (a < .004) discard;
            gl_FragColor = vec4(vec3(.13, .115, .095), a);
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false,
      });
      const mesh = new THREE.InstancedMesh(geo, material, capacity);
      mesh.frustumCulled = false;
      mesh.renderOrder = -.5;
      mesh.count = 0;
      this.scene.add(mesh);
      this.shadowMesh = mesh;
      this.shadowAlpha = alphaAttr;
    }
    if (this.shadowUsed >= this.shadowMesh.instanceMatrix.count) return;
    const i = this.shadowUsed++;
    this.transform.position.set(x + offsetX, .32, y + offsetY);
    this.transform.scale.set(w, 1, d);
    this.transform.rotation.set(0, -angle, 0);
    this.transform.updateMatrix();
    this.shadowMesh.setMatrixAt(i, this.transform.matrix);
    this.shadowAlpha!.setX(i, Math.min(1, alpha));
  }

  private stamp(shape: Shape,x: number,y: number,z: number,w: number,h: number,d: number,color: string,angle=0,alpha=this.actorAlpha,
    pitch=0,roll=0,parentRotation?: THREE.Quaternion,renderOrder=0) {
    const opacity = Math.min(1, Math.round(alpha * 8) / 8);
    if (opacity <= 0) return;
    // 毛绒风格：全局把基础形体换成塞棉花的圆润版本，材质换成毛毡。
    // 一次改动覆盖全部地图、全部道具和角色。
    shape = PLUSH_SHAPE_MAP[shape] ?? shape;
    const bucket = shape === 'plushCanopy' ? this.feltSeamMaterials : this.feltPlainMaterials;
    const stitch = shape === 'plushCanopy' ? 'meridian' : 'none';
    const batch = this.batchFor(this.batches, bucket, () => {
      const m = makeFeltMaterial(opacity, this.pileTexture, stitch);
      if (shape === 'plushBlock') m.onBeforeCompile = chainShaders(m.onBeforeCompile, applyRackSurfaces);
      return m;
    }, shape, opacity, renderOrder, false, this.outlineMaterial);
    this.transform.position.set(x,z,y);
    this.transform.scale.set(w,h,d);
    this.transform.rotation.set(pitch,-angle,roll);
    if (parentRotation) this.transform.quaternion.premultiply(parentRotation);
    this.transform.updateMatrix();
    batch.mesh.setMatrixAt(batch.used,this.transform.matrix);
    batch.outline?.setMatrixAt(batch.used,this.transform.matrix);
    let linear=this.colors.get(color);
    if(!linear) {
      const css=color.replace(/^rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)$/,'rgb($1,$2,$3)');
      if (color === 'rack-grid') {
        linear = new THREE.Color(STORAGE_RACK_FINISH.back);
        linear.r *= -1;
      } else if (color === 'rack-shelf-edge') {
        linear = new THREE.Color(STORAGE_RACK_FINISH.shelf);
        linear.g *= -1;
      } else {
        linear = new THREE.Color().setStyle(css, THREE.SRGBColorSpace);
      }
      this.colors.set(color, linear);
    }
    batch.mesh.setColorAt(batch.used++,linear);
    // 树冠与角色身体额外撒一层绒毛卡片：只有它们需要真正“炸毛”的轮廓。
    if (opacity === 1) {
      const furShape = shape === 'plushCanopy' ? 'canopyFur' : shape === 'plushRound' ? 'duckFur' : undefined;
      if (furShape && Math.max(w, h, d) >= 12) {
        const fur = this.batchFor(this.batches, this.furMaterials, () => makeFurMaterial(this.furBrush),
          furShape, 1, renderOrder, false);
        fur.mesh.setMatrixAt(fur.used, this.transform.matrix);
        fur.mesh.setColorAt(fur.used++, linear);
      }
    }
  }

  private stampLayer(shape: Shape,x: number,y: number,z: number,w: number,h: number,d: number,color: string,
    renderOrder: number,angle=0,alpha=this.actorAlpha,pitch=0,roll=0) {
    this.stamp(shape,x,y,z,w,h,d,color,angle,alpha,pitch,roll,undefined,renderOrder);
  }

  /** 手持枪械：按武器及改装组合批渲染合并后的低多边形枪模。 */
  private stampGun(id: string, gx: number, gy: number, height: number, angle: number, size: number, mods?: readonly TuneType[], elevation = 0, flash = 0) {
    const key = `${id}|${modsKey(mods)}`;
    let batch = this.gunBatches.get(key);
    if (!batch || batch.used >= batch.mesh.instanceMatrix.count) {
      const { geometry, muzzle } = gunGeometry(id, mods);
      const capacity = batch ? batch.used * 2 : 8;
      const mesh = new THREE.InstancedMesh(geometry,this.gunMat,capacity);
      mesh.frustumCulled = false;
      const outline = new THREE.InstancedMesh(geometry,this.outlineMaterial,capacity);
      outline.frustumCulled = false;
      outline.renderOrder = -.5;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      outline.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (batch) {
        (mesh.instanceMatrix.array as Float32Array).set(batch.mesh.instanceMatrix.array);
        (outline.instanceMatrix.array as Float32Array).set(batch.outline.instanceMatrix.array);
        this.scene.remove(batch.mesh); batch.mesh.dispose();
        this.scene.remove(batch.outline); batch.outline.dispose();
      }
      batch = { mesh, outline, muzzle, used: batch?.used ?? 0 };
      this.gunBatches.set(key, batch); this.scene.add(outline); this.scene.add(mesh);
    }
    this.transform.position.set(gx, height, gy);
    // 模型局部 +X 为枪口；游戏世界 x/y 为地面，z 为高度。scale 按角色半径换算“米”。
    this.transform.scale.setScalar(size);
    this.transform.rotation.set(0, -angle, elevation);
    this.transform.updateMatrix();
    batch.mesh.setMatrixAt(batch.used, this.transform.matrix);
    batch.outline.setMatrixAt(batch.used,this.transform.matrix);
    batch.used++;
    if (flash > 0) {
      const tip = this.bodyV.copy(batch.muzzle).applyMatrix4(this.transform.matrix);
      this.stampGlow('crown', tip.x, tip.z, tip.y, size * 1.5, size * 1.8, size * 1.5, '#ffbd48', angle, flash);
      this.stampGlow('round', tip.x, tip.z, tip.y, size * .65, size * .8, size * .65, '#fff3b7', angle, flash);
    }
  }

  /** Emissive additive stamp — fire, sparks, telegraph discs and glow rings. */
  private stampGlow(shape: Shape,x: number,y: number,z: number,w: number,h: number,d: number,color: string,angle=0,alpha=1) {
    // Animated alpha must reuse the same small set of materials across frames.
    const opacity = Math.min(1, Math.round(alpha * 12) / 12);
    if (opacity <= 0) return;
    const batch = this.batchFor(this.glowBatches,this.glowOpacities,()=>{
      const m=this.glowMaterial.clone(); m.opacity=opacity; return m;
    },shape,opacity,0,false);
    this.transform.position.set(x,z,y);
    this.transform.scale.set(w,h,d); this.transform.rotation.set(0,-angle,0); this.transform.updateMatrix();
    batch.mesh.setMatrixAt(batch.used,this.transform.matrix);
    let linear=this.colors.get(color);
    if(!linear) {
      const css=color.replace(/^rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)$/,'rgb($1,$2,$3)');
      linear=new THREE.Color().setStyle(css,THREE.SRGBColorSpace); this.colors.set(color,linear);
    }
    batch.mesh.setColorAt(batch.used++,linear);
  }

  private behindPlayer(g:Game,x:number,y:number,w:number,d:number,height:number) {
    const p=g.player;
    return g.mode!=='demo' && Math.abs(p.x-x)<w/2+p.r && p.y<y+d/2+p.r && p.y>y-height/tilt-d/2-p.r;
  }

  private cover(s: Solid,g:Game) {
    if (s.dead || ['bound','water','tree','container','asset'].includes(s.kind)) return;
    const art = PLUSH_ART[g.mapId] ?? PLUSH_ART.island;
    const x=s.x+(s.t===0?s.w/2:0),y=s.y+(s.t===0?s.h/2:0);
    if (s.kind === 'raid_gate') {
      const alpha = this.behindPlayer(g, x, y, s.w, s.h, 80) ? .25 : 1;
      const metal = s.v === 4 ? '#504054' : '#42484b';
      const vertical = s.h > s.w, span = Math.max(s.w, s.h), depth = Math.min(s.w, s.h);
      const rail = (shape: Shape, offset: number, front: number, z: number, w: number, h: number, d: number, color: string) =>
        this.stamp(shape, x + (vertical ? -front : offset), y + (vertical ? offset : front),
          z, w, h, d, color, vertical ? Math.PI / 2 : 0, alpha);
      for (const side of [-1, 1]) {
        rail('block', side * (span / 2 - 5), 0, 41, 10, 82, depth + 4, '#8d7868');
      }
      const cells = Math.max(6, Math.round(span / 17));
      for (let column = 1; column < cells; column++) {
        const dx = (column / cells - .5) * span;
        rail('block', dx, 0, 38, 6, 75, 9, metal);
        rail('crown', dx, 0, 77, 8, 10, 9, '#ad8d5d');
      }
      for (const z of [17, 54, 70]) rail('block', 0, 0, z, span, 6, 11, metal);
      for (const face of [-1, 1]) {
        rail('block', 0, face * 7, 42, 28, 24, 7, '#b89a61');
        rail('block', 0, face * 12, 42, 5, 9, 3, '#574353');
      }
      return;
    }
    if (s.kind === 'train') { this.trainCar(s,g,x,y); return; }
    if (s.kind === 'range_target') {
      this.stamp('block', x, y, 3, 48, 6, 34, '#565e55');
      this.stamp('block', x, y, 17, 5, 29, 5, '#68736a');
      for (const side of [-1, 1]) {
        this.stamp('drum', x, y + side * 2.5, 34, 43, 4, 43, '#f0e8cd', 0, 1, Math.PI / 2);
        this.stamp('drum', x, y + side * 5, 34, 30, 2, 30, '#ba5438', 0, 1, Math.PI / 2);
        this.stamp('drum', x, y + side * 6.5, 34, 13, 1.2, 13, '#f3d68c', 0, 1, Math.PI / 2);
      }
      return;
    }
    if(s.t===1) {
      this.stamp('drum',x,y,9,s.r*2,18,s.r*2,s.kind==='barrel'?'#b9573f':'#786549');
      this.stamp('drum',x,y,14,s.r*2+.5,3,s.r*2+.5,'#4d5148'); return;
    }
    const castle = s.kind === 'castle_wall';
    const wall = s.kind === 'wall' || castle;
    const [fencePost, fenceRail] = FENCE_COLORS[g.mapId];
    const isCargo = s.kind === 'cargo';
    const isSandbag = s.kind === 'sandbag';
    const color = castle ? '#614179' : wall ? art.wall : s.kind === 'fence' ? '#9e9273' : '#818779';
    const h = castle ? 68 : wall ? 48 : isCargo ? 36 : isSandbag ? 22 : s.kind === 'rack' ? 25 : s.kind === 'fence' ? 34 : 21;
    this.stamp('block', x + h * .12, y - h * .12, .35, s.w + h * .24, .45, s.h + h * .24, '#35402e', 0, .25);
    const alpha = this.behindPlayer(g, x, y, s.w, s.h, h) ? .2 : 1;
    const angle = s.w >= s.h ? 0 : Math.PI / 2;
    if (s.kind === 'car') {
      this.parkedCover(x, y, s.w >= s.h ? Math.PI / 2 : 0, Math.min(s.w, s.h), Math.max(s.w, s.h), 1, alpha);
      return;
    }
    if (isCargo) {
      this.shippingContainer(x, y, angle, Math.max(s.w, s.h), Math.min(s.w, s.h), h, 0, s.v, alpha);
      return;
    }
    if (isSandbag) {
      this.sandbagWall(x, y, angle, Math.max(s.w, s.h), Math.min(s.w, s.h), h, alpha);
      return;
    }
    if (s.kind === 'rack') {
      const length = Math.max(s.w, s.h), depth = Math.min(s.w, s.h);
      const { top, brace } = STORAGE_RACK_FINISH;
      const shift = Math.min(4.5, length * .1);
      const shelfZ = h * .31;
      const rackPart = (u: number, v: number, z: number, w: number, height: number, d: number, color: string) =>
        this.stamp('block', x + u * Math.cos(angle) - v * Math.sin(angle), y + u * Math.sin(angle) + v * Math.cos(angle),
          z, w, height, d, color, angle, alpha);
      rackPart(0, -depth * .43, h * .52, length, h * .96, depth * .12, 'rack-grid');
      rackPart(0, -depth * .26, h + .6, length, 2.4, depth * .48, top);
      rackPart(0, depth * .095, shelfZ, length, 2.2, depth * .81, 'rack-shelf-edge');
      for (const side of [-1, 1]) rackPart(side * (length / 2 - shift), depth * .25, h / 2, 4, h, depth * .34, brace);
      for (const item of STORAGE_RACK_STOCK) {
        rackPart(item.u * length, item.v * depth, shelfZ + 1.1 + item.height / 2, Math.min(29, length * item.width),
          item.height, depth * item.depth, item.color);
      }
      return;
    }
    this.actorAlpha=alpha;
    this.stamp('block',x,y,h/2,s.w,h,s.h,color,0,alpha);
    this.stamp('block',x,y,h+1,s.w+1,2,s.h+1,castle?'#e0b95e':wall?art.trim:'#b3b29b',0,alpha);
    if (wall) {
      const floor = g.map.floors.find(f => {
        const inset = f.wallInset ?? 0;
        return f.roofed && x >= f.x - inset && x <= f.x + f.w + inset &&
          y >= f.y - inset && y <= f.y + f.h + inset;
      });
      // 毛绒风格：墙面是一整块抓绒布，不画木板/瓷砖接缝。
      void floor;
    }
    if (castle) {
      this.stamp('block', x, y, 7, s.w + 3, 14, s.h + 3, '#3f2e51');
      this.stamp('block', x, y, 47, s.w + 2, 3, s.h + 2, '#b78d48');
    }
    if(s.kind==='fence') {
      const alongX=s.w>s.h, length=Math.max(s.w,s.h), count=Math.max(2,Math.floor(length/20));
      for(let i=0;i<=count;i++) {
        const offset=-length/2+length*i/count;
        this.stamp('block',x+(alongX?offset:0),y+(alongX?0:offset),h*.58,alongX?3.5:3,h*1.15,alongX?3:3.5,fencePost);
      }
      for(const z of [h*.35,h*.88])this.stamp('block',x,y,z,alongX?length:4,3,alongX?4:length,fenceRail);
    }
    this.actorAlpha=1;
  }

  private vendingMachine(x: number, y: number, width: number, depth: number, height: number, rot: number, alpha: number, searchable: boolean) {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const panel = (u: number, v: number, z: number, w: number, h: number, d: number, color: string) =>
      this.stamp('block', x + u * cos - v * sin, y + u * sin + v * cos, z, w, h, d, color, rot, alpha,
        0, 0, undefined, searchable ? 3 : 0);
    const face = depth / 2;
    panel(0, 0, height / 2, width, height, depth, VENDING_FINISH.body);
    panel(-width * .09, face + .35, height * .62, width * .79, height * .58, .8, VENDING_FINISH.frame);
    panel(-width * .09, face + .85, height * .62, width * .73, height * .53, .85, '#213940');
    for (const [i, color] of VENDING_STOCK_COLORS.entries()) {
      panel(width * (-.30 + i * .17), face + 1.3, height * .59, width * .108, height * .24, .8, color);
    }
    if (searchable) {
      panel(-width * .09, face + 1.4, height * .85, width * .65, 2, 1.1, '#d1dfb8');
      panel(width * .34, face + 1, height * .39, width * .16, 3.2, 1.3, '#eac47e');
    } else {
      this.stamp('block', x, y + 1, .42, width + 5, .55, depth + 5, '#393630', rot, .25);
    }
  }

  private shippingContainer(x: number, y: number, angle: number, length: number, depth: number,
    height: number, base: number, variant: number, alpha: number) {
    const { body, rib, frame } = CARGO_FINISHES[Math.abs(variant) % CARGO_FINISHES.length];
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const part = (shape: Shape, u: number, v: number, z: number, w: number, h: number, d: number, color: string) =>
      this.stamp(shape, x + u * cos - v * sin, y + u * sin + v * cos, base + z, w, h, d, color, angle, alpha);

    part('block', 0, 0, height / 2, length - 3, height - 2, depth - 3, body);
    part('block', 0, 0, height - 2, length - 5, 2, depth - 5, body);
    for (const side of [-1, 1]) {
      for (const z of [2, height - 2]) part('block', 0, side * (depth / 2 - 2), z, length, 4, 4, frame);
      for (const end of [-1, 1]) {
        part('block', end * (length / 2 - 2.5), side * (depth / 2 - 2.5), height / 2, 5, height, 5, frame);
      }
    }
    for (const end of [-1, 1]) for (const side of [-1, 1]) {
      const u = end * (length / 2 - 3.5), v = side * (depth / 2 - 3.5);
      part('block', u, v, height - 2, 7, 5, 7, '#667078');
      part('block', u, v, height + .65, 3.1, .55, 3.1, '#313d44');
      part('block', u, v, 3, 7, 6, 7, '#56616a');
    }
    const ribCount = Math.ceil((length - 12) / 8);
    for (let i = 1; i < ribCount; i++) {
      const u = (i / ribCount - .5) * (length - 12);
      for (const side of [-1, 1]) part('block', u, side * (depth / 2 - 1), height / 2, 3, height - 7, 2.5, rib);
      part('block', u, 0, height - .55, 2.6, 1.5, depth - 9, rib);
    }
    for (const end of [-1, 1]) {
      const u = end * (length / 2 - 1);
      for (const z of [2, height - 2]) part('block', u, 0, z, 2, 4, depth, frame);
      part('block', u, 0, height / 2, 2, height - 8, 1.8, frame);
      for (const side of [-1, 1]) {
        const v = side * depth * .25;
        part('block', u + end, v, height / 2, 1.8, height - 8, 1.7, '#b9c1b8');
        part('block', u + end, v - side * 2, height * .39, 2.4, 2.3, 5, '#d2bc83');
      }
    }

    for (const side of [-1, 1]) {
      const spot = side * length * .27;
      part('block', spot, side * (depth / 2 + .35), height * .24, 6, 2.4, .8, '#92533c');
      part('block', spot + 3, side * (depth / 2 + .35), height * .19, 2.6, 3.5, .8, '#764735');
      part('block', -spot, side * (depth / 2 - 6), height + .15, 4, .8, 2.5, '#a16648');
    }

    const badgeWidth = Math.min(39, length * .49);
    // 只做侧面彩绘：顶面盖一枚 logo，俯视下就成了每只箱子顶上的污点。
    // 参考实物橡胶鸭：亮明黄身体、橙扁嘴、纯黑小圆眼（无眼白）。暖褐细描边保留 45° 俯视下的可读性。
    const cream = '#eadbb5', duck = '#ffd21f', duckLit = '#ffe58a', outline = '#c08c1c', bill = '#ff9e2c', eye = '#171717';
    for (const side of [-1, 1]) {
      const face = side * (depth / 2 + .65), v = face + side * 1.55, z = height * .53;
      part('block', 0, face, z, badgeWidth, height * .62, 1.7, frame);
      part('block', 0, face + side, z, badgeWidth - 3, height * .62 - 3, .7, cream);
      // 小黄鸭：浅暖色细描边 → 亮黄身体与大圆头 → 小高光 → 橙扁嘴 → 纯黑眼珠（无眼白）
      part('round', -3.5, v, z - 1.4, 16, 8.6, 1.2, outline);
      part('round', 4.5, v, z + 2.4, 9.2, 8.6, 1.2, outline);
      part('round', -3.5, v + side * .6, z - 1.4, 15, 7.6, 1.2, duck);
      part('round', 4.5, v + side * .6, z + 2.4, 8, 7.6, 1.2, duck);
      part('round', -5.8, v + side * .72, z + .2, 4.6, 1.7, 1.2, duckLit);
      part('round', 9.6, v + side * .6, z + 1.2, 7, 3.1, 1.2, bill);
      part('round', 5.8, v + side * .78, z + 3.9, 2.1, 2.1, 1, eye);
    }
  }

  private sandbagWall(x: number, y: number, angle: number, length: number, depth: number, height: number, alpha: number) {
    height = Math.min(height, 45);
    const colors = ['#b0976b', '#c0a678', '#d1b886', '#b9a176'];
    const count = Math.max(2, Math.round(length / 24));
    const cos = Math.cos(angle), sin = Math.sin(angle), step = length / count;
    const part = (shape: Shape, u: number, v: number, z: number, w: number, h: number, d: number, color: string) =>
      this.stamp(shape, x + u * cos - v * sin, y + u * sin + v * cos, z, w, h, d, color, angle, alpha);
    for (let row = 0; row < 2; row++) {
      const bags = count - row, depthFraction = row ? .86 : 1;
      const z = height * (row ? .66 : .25);
      for (let i = 0; i < bags; i++) {
        const u = (i - (bags - 1) / 2) * step;
        part('round', u, 0, z, step * (row ? 1.06 : 1), height * .52, depth * depthFraction, colors[(i + row * 2) % colors.length]);
        for (const side of [-1, 1]) {
          part('block', u, side * depth * depthFraction * .485, z, step * .39, .7, .8, '#8c7550');
          if (row) part('block', u + side * 2, side * depth * .27, z + height * .19, 2, .5, 1.2, '#ddc396');
        }
      }
    }
    for (const end of [-1, 1]) {
      part('round', end * (length / 2 - step * .24), 0, height * .53, step * .48, height * .58, depth * .78, '#ad9367');
    }
    part('block', 0, 0, height * .915, length - step * .5, height * .08, Math.max(3, depth * .13), '#c6aa7a');
  }

  private parkedCover(x: number, y: number, rot: number, width: number, length: number, scale: number, alpha: number) {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const vertical = Math.min(scale, 46 / 33);
    const part = (shape: Shape, u: number, v: number, z: number, w: number, h: number, d: number, color: string) =>
      this.stamp(shape, x + u * width * cos - v * length * sin, y + u * width * sin + v * length * cos,
        z * vertical, w * width, h * vertical, d * length, color, rot, alpha);
    for (const side of [-1, 1]) {
      for (const ax of [-.31, .31]) part('drum', side * .51, ax, 7, .34, 12, .27, '#262b2e');
      part('block', side * .29, -.46, 17, .19, 4, .065, '#f3e3ae');
      part('block', side * .33, .46, 15, .12, 3.5, .06, '#b85847');
      part('block', side * .426, -.07, 26, .025, 7, .24, '#698995');
    }
    part('block', 0, 0, 14.5, 1, 14, .89, '#5d6b4f');
    part('block', 0, -.07, 25.5, .85, 11, .37, '#3c4a3a');
    part('block', 0, -.263, 26, .75, 7, .028, '#789aa5');
    part('block', 0, .12, 26, .72, 7, .028, '#4e6c78');
    part('block', 0, -.07, 31.1, .87, 2.6, .39, '#69775a');
  }

  /** Rail solids reuse the reference boxcar asset; long spans become coupled cars. */
  private trainCar(s: Solid, g: Game, x: number, y: number) {
    this.actorAlpha = this.behindPlayer(g, x, y, s.w, s.h, 42) ? .2 : 1;
    const rot = s.w >= s.h ? 0 : Math.PI / 2;
    const len = Math.max(s.w, s.h), width = Math.min(s.w, s.h);
    const count = Math.max(1, Math.round(len / 150));
    const gap = 8;
    const scale = Math.min(len / (count * 166 + (count - 1) * gap), width / 42);
    const liveries = ['#825344', '#3f6573', '#556447', '#8a5a3c'];
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * (166 * scale + gap);
      this.lowPolyProp({
        kind: i % 2 ? 'freight_flatcar' : 'freight_boxcar',
        x: x + offset * Math.cos(rot), y: y + offset * Math.sin(rot),
        rot, scale, paint: liveries[(Math.abs(Math.round(s.v)) + i) % liveries.length],
      });
    }
    this.actorAlpha = 1;
  }

  private lowPolyProp(prop: SceneryProp, vehicle?: Vehicle) {
    const {x,y,scale,rot,kind}=prop;
    const altitude = vehicle?.altitude ?? 0;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    let assembly = rot, pivotX = 0, pivotY = 0;
    let cosAssembly = cos, sinAssembly = sin, originX = x, originY = y;
    const aimTurret = (dx: number, dy: number) => {
      if (!vehicle) return;
      pivotX = dx; pivotY = dy;
      assembly = vehicle.aim + Math.PI;
      cosAssembly = Math.cos(assembly);
      sinAssembly = Math.sin(assembly);
      originX = x + scale * (dx * cos - dy * sin);
      originY = y + scale * (dx * sin + dy * cos);
    };
    const block=(dx:number,dy:number,z:number,w:number,h:number,d:number,color:string,angle=rot)=>
      this.stamp('block',x+dx*Math.cos(rot)-dy*Math.sin(rot),y+dx*Math.sin(rot)+dy*Math.cos(rot),z,w*scale,h*scale,d*scale,color,angle);
    const part = (shape: Shape, dx: number, dy: number, z: number, w: number, h: number, d: number, color: string, pitch = 0, opacity = 1, roll = 0) => {
      const localX = dx - pivotX, localY = dy - pivotY;
      this.stamp(shape, originX + scale * (localX * cosAssembly - localY * sinAssembly),
        originY + scale * (localX * sinAssembly + localY * cosAssembly),
        z * scale + altitude, w * scale, h * scale, d * scale, color, assembly, this.actorAlpha * opacity, pitch, roll);
    };
    const contactShadow = (w: number, d: number) =>
      this.softShadow(x, y, w * scale * 1.18, d * scale * 1.18, .4, rot);
    const truck = prop.americanRig ? americanTruck(kind) : undefined;
    if (truck) {
      part('round', 2, 5, .35, truck.footprint[0] * 2, .5, truck.footprint[1] * 2, '#30392c', 0, .25);
      for (const [dx, dy, z, w, h, d, color, shape = 'block'] of truck.parts)
        part(shape, dx, dy, z, w, h, d, color);
      return;
    }
    switch (kind) {
      case 'drive_f150':
      case 'drive_silverado': {
        const silverado = kind === 'drive_silverado';
        const paint = vehicle?.wreck ? '#514d47' : prop.paint ?? (silverado ? '#9b8b6e' : '#496579');
        const trim = silverado ? '#c3c2b6' : '#606c70';
        const glass = '#283d47';
        const tire = '#202528';
        part('round', 0, 0, .26, 119, .38, 72, '#282e2d', 0, .3);
        part('block', 0, 0, 14, 101, 10, 39, '#393f40');
        for (const axle of [-33, 34]) for (const side of [-1, 1]) {
          part('tankWheel', axle, side * 24, 13, 24, 24, 8, tire);
          part('tankWheel', axle, side * 28.3, 13, 10.8, 10.8, 1.7, silverado ? '#aeb4b2' : '#9ba8ad');
          part('drum', axle, side * 29.4, 13, 4.4, 2.1, 4.4, '#4b5458');
        }
        part('block', 0, 20, 21, 96, 14, 4, paint);
        part('block', 0, -20, 21, 96, 14, 4, paint);
        part('block', 0, 0, 22, 91, 15, 39, paint);
        // Tall pickup cab with blue gray glass, separate hood and open cargo bed.
        part('block', -7, 0, 34, 39, 12, 37, paint);
        part('block', -8, 0, 42, 33, 3, 34, silverado ? '#555b5b' : '#303e43');
        part('block', -24, 0, 38, 5, 7, 30, glass, 0, 1, -.3);
        for (const side of [-1, 1]) {
          part('block', -7, side * 19.1, 36, 21, 7, 1.2, glass);
          part('block', 3, side * 19.5, 34, 2, 9, 1.2, trim);
          part('block', -8, side * 20.2, 28.5, 2, 2, 1.5, '#c9c5ab');
        }
        part('block', -34, 0, 29, 30, 8, 39, paint);
        part('block', 31, 0, 27, 33, 6, 39, paint);
        part('block', 32, 0, 30.5, 29, 1.4, 33, silverado ? '#353c38' : '#3d4441');
        for (const side of [-1, 1]) part('block', 31, side * 18, 32, 34, 3, 3, paint);
        part('block', 49, 0, 28, 3, 8, 40, trim);
        part('block', -50, 0, 21, 4, 5, 44, silverado ? '#bac0bd' : '#68787e');
        part('block', -50, 0, 27, 2, 8, 19, silverado ? '#303a3d' : '#27353a');
        for (const side of [-1, 1]) {
          part('block', -49, side * 14.5, 29, 2.5, 5, 8, '#f3d47e');
          part('block', 49, side * 14.5, 28, 2.5, 4, 7, '#d74738');
        }
        // Mirrors and door pulls break up the cab silhouette at low-poly scale.
        for (const side of [-1, 1]) {
          part('block', -25, side * 22, 34, 4, 3, 2.5, trim);
          part('block', 1, side * 20, 30, 5, 1.3, 1.2, silverado ? '#e1d5bd' : '#bdc3c1');
        }
        return;
      }
      case 'drive_crown_vic':
      case 'drive_charger': {
        const crown = kind === 'drive_crown_vic';
        const paint = vehicle?.wreck ? '#514d47' : prop.paint ?? (crown ? '#c8cbc4' : '#5d4142');
        const trim = crown ? '#dedbcf' : '#7e3231';
        const glass = crown ? '#26373c' : '#202c32';
        const tire = '#1e2225';
        part('round', 0, 0, .25, 119, .38, 70, '#282e2d', 0, .3);
        part('block', 0, 0, 13, 101, 9, 38, '#343a3a');
        for (const axle of [-32, 31]) for (const side of [-1, 1]) {
          part('tankWheel', axle, side * 23.5, 12, crown ? 22.8 : 21, crown ? 22.8 : 21, 7.5, tire);
          part('tankWheel', axle, side * 27.5, 12, crown ? 9 : 10.5, crown ? 9 : 10.5, 1.5, crown ? '#afb2ad' : '#9c9c99');
          part('drum', axle, side * 28.6, 12, 4, 1.8, 4, '#4d5455');
        }
        part('block', 0, 0, 21, 98, 14, 43, paint);
        // Sedan silhouettes: separate hood, four door cabin, and trunk deck.
        part('block', -31, 0, 27, crown ? 36 : 38, 8, 42, paint);
        part('block', 1, 0, 31, crown ? 42 : 38, 15, crown ? 36 : 35, paint);
        part('block', 1, 0, crown ? 40 : 41, crown ? 36 : 33, 3.4, crown ? 32 : 31, crown ? '#303b3e' : '#202a30');
        part('block', -14, 0, 35, crown ? 5 : 6, 8, 29, glass, 0, 1, -.32);
        part('block', 16, 0, 35, 5, 8, 29, glass, 0, 1, .3);
        for (const side of [-1, 1]) {
          part('block', 0, side * (crown ? 19 : 18), 34, 24, 8, 1.3, glass);
          part('block', 2, side * 20, 33, 2, 10, 1.5, trim);
          part('block', -12, side * 20, 29, 2, 8, 1.4, paint);
          part('block', 8, side * 20, 29, 2, 8, 1.4, paint);
          part('block', -1, side * 20.5, 29, 4, 1.4, 1.3, crown ? '#f0e8cb' : '#c7bca2');
        }
        part('block', 32, 0, 26, crown ? 26 : 23, 7, 42, paint);
        part('block', -51, 0, 22, 3.2, 5, 43, crown ? '#c5c6c0' : '#373a3c');
        part('block', 47, 0, 22, 3, 5, 44, crown ? '#aaa9a1' : '#373a3c');
        for (const side of [-1, 1]) {
          part('block', -49, side * 15, 29, 2.3, 4.5, 8, '#f5d782');
          part('block', 46, side * 15, 28, 2.5, 4, 8, '#d84339');
        }
        if (crown) {
          // Crown Victoria police package lightbar, small enough not to read as a roof rack.
          part('block', 0, 0, 43.5, 13, 2.4, 7, '#394349');
          part('block', 0, -4, 44.8, 5.5, 2, 3.2, '#386bd0');
          part('block', 0, 4, 44.8, 5.5, 2, 3.2, '#d2453e');
          part('block', -48, 0, 25, 1.8, 1.5, 15, '#d7d8d2');
        } else {
          part('block', -34, 0, 31.7, 22, 1.2, 29, '#37383b');
          part('block', -51, 0, 26, 2.5, 4, 18, '#272c30');
        }
        return;
      }
      case 'wall_rubble':
        part('groundPatch', 0, 0, .4, 72, 1, 49, '#625947', 0, .62);
        for (const [dx, dy, h, color] of [[-22, -9, 13, '#777264'], [-13, 7, 16, '#a29680'],
          [-1, -5, 24, '#8c826d'], [12, 13, 10, '#8a826f'], [24, -7, 9, '#a89b85']] as const) {
          part('crown', dx, dy, h * .33, h * 1.4, h, h * .93, color);
        }
        return;
      case 'outpost_aav': {
        const paint = prop.paint ?? '#65724d';
        const trim = '#3b4840', panel = '#8d9b82';
        part('round', 0, 0, .28, 125, .45, 77, '#425357', 0, .31);
        for (const side of [-1, 1]) {
          part('tankTrack', 0, side * 26, 9.5, 106, 19, 15, '#282f2d');
          for (let wheel = 0; wheel < 6; wheel++) {
            const axle = (wheel - 2.5) * 14.5;
            part('tankWheel', axle, side * 33.2, 8.5, 11.2, 11.2, 2.8, '#788475');
            part('tankWheel', axle, side * 34.75, 8.5, 4.3, 4.3, 1.1, '#495548');
          }
          part('block', 3, side * 27.7, 24, 88, 2, 3.5, trim);
          for (const end of [-1, 1]) part('block', end * 36, side * 29.7, 28.2, 10, 6, 2.3, '#83907b');
        }
        part('aavHull', 0, 0, 28.5, 118, 26, 62, paint);
        // The wide bow ramp follows the forward rake of the hull.
        part('block', -51, 0, 29, 1.5, 24, 45, '#78846a', 0, 1, .59);
        for (const side of [-1, 1]) {
          part('block', -51.6, side * 18, 29, 2, 22, 2.1, trim, 0, 1, .59);
          part('block', -56, side * 23, 36, 4, 3, 5, '#d6d7a7');
        }
        part('block', 23, 0, 42.1, 51, 2.8, 39, trim);
        part('block', 24, -10, 44, 45, 1.6, 15, panel);
        part('block', 24, 10, 44, 45, 1.6, 15, '#758468');
        for (const side of [-1, 1]) part('block', 48, side * 26, 43, 12, 4, 9, '#bbc3ae');
        if (vehicle?.wreck) return;
        aimTurret(-20, -5);
        part('drum', -20, -5, 43, 25, 3, 25, trim);
        part('tankArmor', -21, -5, 47, 22, 9, 22, paint);
        part('tankBarrel', -39, -5, 47, 27, 2.5, 2.5, '#35423c');
        return;
      }
      case 'outpost_btr': {
        const paint = prop.paint ?? '#a39b80';
        const trim = '#49514a', hatch = '#808b7d';
        part('round', 0, 0, .27, 126, .45, 80, '#425357', 0, .31);
        part('block', 0, 0, 11, 91, 11, 34, '#4a5654');
        for (const side of [-1, 1]) {
          for (const axle of [-41, -16, 13, 39]) {
            part('tankWheel', axle, side * 31, 10.3, 20.6, 20.6, 12.5, '#252c2e');
            part('tankWheel', axle, side * 37.65, 10.3, 11.7, 11.7, 1.2, '#5b6761');
            part('tankWheel', axle, side * 38.5, 10.3, 5.1, 5.1, .9, '#9ba498');
          }
          part('block', 17, side * 25.8, 24, 23, 5, 2, trim);
        }
        part('btrHull', 0, 0, 20, 121, 17.5, 58, trim);
        part('tankArmor', 2, 0, 28, 110, 12, 56, paint);
        part('block', -34, 0, 32.29, 12, 1.1, 24, hatch, 0, 1, .46);
        for (const side of [-1, 1]) {
          part('block', 26, side * 10, 34.4, 18, 1.4, 13, '#bdc1ac');
          part('block', -36.3, side * 7, 32, 5.6, 1, 6, '#3c4c4f', 0, 1, .46);
          part('block', -54, side * 15, 26, 3, 3, 4, '#e0d3a8');
        }
        part('block', 40, 0, 34.6, 9, 1.1, 29, trim);
        if (vehicle?.wreck) return;
        aimTurret(-9, 0);
        part('drum', -9, 0, 34, 25, 3, 25, trim);
        part('tankArmor', -9, 0, 39.25, 24, 10, 24, paint);
        part('tankBarrel', -28, 0, 39, 24, 3.1, 3.1, '#46534e');
        return;
      }
      case 'outpost_tank': {
        const paint = prop.paint ?? '#93a29a';
        const armorShade = '#51615d', panel = '#b5c3be', track = '#262f34';
        part('round', 0, 0, .32, 122, .5, 76, '#425357', 0, .34);
        for (const side of [-1, 1]) {
          part('tankTrack', 0, side * 26, 10, 108, 20, 16, track);
          for (let i = 0; i < 6; i++) {
            const axle = (i - 2.5) * 15;
            part('tankWheel', axle, side * 34.4, 9.1, 13.2, 13.2, 3.5, '#596769');
            part('tankWheel', axle, side * 36.2, 9.1, 5.2, 5.2, 1.3, '#899a96');
          }
          for (const end of [-1, 1]) part('tankWheel', end * 47, side * 34, 12, 10, 10, 2, '#697773');
          for (let i = 0; i < 4; i++) {
            const axle = (i - 1.5) * 23;
            part('block', axle, side * 33.7, 18.6, 21, 6, 3.2, i % 2 ? armorShade : paint);
          }
          for (let i = 0; i < 11; i++) {
            part('block', (i - 5) * 8.8, side * 26, 19.7, 1.9, 1.1, 12, '#596063');
          }
        }
        // Sloped hull and turret sit above a pair of visible track assemblies.
        part('tankArmor', 0, 0, 24, 108, 16, 61, paint);
        part('block', 32, 0, 32.1, 27, 1.1, 37, armorShade);
        part('block', -19, -13, 32.25, 17, .8, 12, panel);
        part('block', -19, 13, 32.25, 17, .8, 12, '#6e8380');
        for (const offset of [-11, -4, 4, 11]) part('block', 35, offset, 33.1, 19, 1, 1.3, '#34464b');
        if (vehicle?.wreck) return;
        aimTurret(7, 0);
        part('drum', 7, 0, 33.5, 36, 4, 36, '#424e50');
        part('tankArmor', 5, 0, 41.5, 53, 16, 44, paint);
        part('block', 8, -11, 50, 21, 1.3, 10, '#d6ded9');
        part('drum', 14, 9, 50.6, 13, 3.8, 12, armorShade);
        part('block', 17, 9, 53, 4.2, 1.5, 3, panel);
        part('block', 28, -13, 42.5, 11, 7, 9, armorShade);
        part('block', 28, 13, 42.5, 11, 7, 9, '#758884');
        part('block', -18, 0, 43, 9, 11, 16, armorShade);
        part('tankBarrel', -46, 0, 43.6, 54, 5.6, 5.6, '#46565a');
        part('tankBarrel', -50, 0, 43.6, 22, 7.2, 7.2, '#8b9d9a');
        part('tankBarrel', -76, 0, 43.6, 12, 8, 8, '#566969');
        part('tankBarrel', -81.7, 0, 43.6, 1, 4.8, 4.8, '#283439');
        return;
      }
      case 'range_howitzer': {
        // The wheels, split trails and barrel all use the same carriage rotation.
        part('block', 8, 0, 13, 64, 9, 18, '#596257');
        part('block', 42, 0, 10, 30, 5, 11, '#6c7568');
        part('tankWheel', 13, -31, 17, 31, 31, 9, '#343b39');
        part('tankWheel', 13, -31, 17, 15, 15, 10, '#8c9384');
        part('tankWheel', 13, 31, 17, 31, 31, 9, '#343b39');
        part('tankWheel', 13, 31, 17, 15, 15, 10, '#8c9384');
        part('block', -9, 0, 24, 32, 11, 27, '#777d70');
        part('block', -7, -18, 26, 21, 18, 3, '#9ba08c');
        part('block', -7, 18, 26, 21, 18, 3, '#9ba08c');
        part('drum', -11, 0, 34, 29, 15, 29, '#555e55');
        part('tankArmor', -14, 0, 42, 29, 13, 27, '#89907b');
        part('block', -18, 0, 49, 23, 2, 31, '#b5b69d');
        // Trail legs angle out behind the gun and finish in broad spades.
        for (const side of [-1, 1]) {
          this.stamp('block', x + Math.cos(rot) * 32 - Math.sin(rot) * side * 22,
            y + Math.sin(rot) * 32 + Math.cos(rot) * side * 22, 7, 58 * scale, 7 * scale, 8 * scale,
            '#62695d', rot + side * .32);
          this.stamp('block', x + Math.cos(rot) * 59 - Math.sin(rot) * side * 34,
            y + Math.sin(rot) * 59 + Math.cos(rot) * side * 34, 6, 15 * scale, 5 * scale, 27 * scale,
            '#4a5149', rot + side * .32);
        }
        part('block', -27, 0, 47, 16, 18, 35, '#a4a58e');
        part('block', -34, 0, 54, 8, 7, 19, '#b7b79d');
        part('tankBarrel', -51, 0, 57, 77, 7.5, 7.5, '#4a5149', 0, 1, -.34);
        part('tankBarrel', -88, 0, 69, 11, 13, 13, '#62695c', 0, 1, -.34);
        part('block', -94, 0, 71, 5, 5, 14, '#343b36');
        part('block', -21, -11, 55, 5, 8, 5, '#c5b990');
        return;
      }
      case 'range_antiair': {
        // Oerlikon GDF: twin 35 mm barrels on a rotating pedestal and four-leg trailer.
        part('block', 4, 0, 7, 100, 7, 13, '#43534d');
        for (const side of [-1, 1]) {
          this.stamp('tankWheel', x + Math.cos(rot) * 3 - Math.sin(rot) * side * 35,
            y + Math.sin(rot) * 3 + Math.cos(rot) * side * 35, 13 * scale,
            24 * scale, 24 * scale, 9 * scale, '#252e2d', rot);
          this.stamp('tankWheel', x + Math.cos(rot) * 3 - Math.sin(rot) * side * 35,
            y + Math.sin(rot) * 3 + Math.cos(rot) * side * 35, 13 * scale,
            12 * scale, 12 * scale, 10 * scale, '#829087', rot);
          this.stamp('block', x + Math.cos(rot) * 35 - Math.sin(rot) * side * 23,
            y + Math.sin(rot) * 35 + Math.cos(rot) * side * 23, 6, 59 * scale, 6 * scale, 7 * scale,
            '#718077', rot + side * .32);
          this.stamp('block', x + Math.cos(rot) * 60 - Math.sin(rot) * side * 36,
            y + Math.sin(rot) * 60 + Math.cos(rot) * side * 36, 4, 16 * scale, 4 * scale, 23 * scale,
            '#4e5c55', rot + side * .32);
        }
        part('drum', 0, 0, 15, 43, 17, 43, '#758378');
        part('drum', 0, 0, 24, 33, 7, 33, '#3d4944');
        aimTurret(0, 0);
        part('tankArmor', 7, 0, 36, 37, 16, 35, '#546b61');
        part('block', 14, 0, 46, 24, 4, 29, '#a2aa91');
        part('block', 15, -13, 37, 23, 14, 3, '#899486');
        part('block', 15, 13, 37, 23, 14, 3, '#899486');
        for (const side of [-1, 1]) {
          // Two full-length, visibly separated barrels with stepped flash suppressors.
          part('tankBarrel', -24, side * 8, 50, 60, 5.8, 5.8, '#303c39', 0, 1, -.57);
          part('tankBarrel', -53, side * 8, 67, 12, 9, 9, '#738077', 0, 1, -.57);
          part('block', -58, side * 8, 69, 4, 4, 10, '#25302c');
        }
        part('block', 23, 0, 53, 13, 8, 15, '#414e48');
        part('round', 26, 0, 60, 9, 9, 9, '#a9b39e');
        part('block', 27, -8, 50, 8, 6, 4, '#d1c28a');
        return;
      }
      case 'range_t90':
      case 'range_leopard2':
      case 'range_challenger2':
      case 'range_type99':
      case 'range_k2': {
        const model = kind;
        const { dark, accent } = this.rangeTankTurretColors(model);
        const green = vehicle?.wreck ? '#514d47' : prop.paint ?? '#66714f';
        const wheelCount = model === 'range_leopard2' ? 7 : 6;
        const wheelPitch = wheelCount === 7 ? 13.2 : 15.5;
        const track = model === 'range_leopard2' ? '#272a28' : '#222927';
        const skirt = model === 'range_leopard2' ? ['#8b7650', '#625a42', '#a68e5e', '#4e5140']
          : model === 'range_t90' ? ['#536345', '#71805a', '#46553d', '#687653']
            : model === 'range_challenger2' ? ['#465342', '#6a7558', '#39463a', '#59694b']
              : model === 'range_type99' ? ['#536344', '#81805b', '#4c5b3d', '#a1925f']
                : ['#5d6148', '#8c825b', '#4c5941', '#b09e6d'];
        part('round', 0, 0, .4, 130, .5, 84, '#353c39', 0, .3);
        for (const side of [-1, 1]) {
          part('tankTrack', 0, side * 27, 10, 110, 20, 17, track);
          for (let i = 0; i < wheelCount; i++) {
            const axle = (i - (wheelCount - 1) / 2) * wheelPitch;
            const wheelColor = i % 2 ? '#646b5e' : '#73796b';
            part('tankWheel', axle, side * 35.5, 10, 14.3, 14.3, 3.8, wheelColor);
            part('tankWheel', axle, side * 37.45, 10, 7.2, 7.2, 1.45, accent);
            part('tankWheel', axle, side * 38.25, 10, 2.8, 2.8, .8, '#343a36');
          }
          for (const end of [-1, 1]) {
            const axle = end * 47;
            part('tankWheel', axle, side * 35.5, 10, 17, 17, 4, dark);
            part('tankWheel', axle, side * 37.7, 10, 8.2, 8.2, 1.5, accent);
          }
          // Individual side skirt plates, with raised seams and fasteners like the M1 model.
          for (let i = 0; i < 4; i++) {
            const axle = (i - 1.5) * 22.5;
            part('tankArmor', axle, side * 31.5, 20, 20, 7.5, 4.1, skirt[i]);
            part('block', axle, side * 33.75, 16.1, 19.5, 1.2, 1.5, dark);
            for (const bolt of [-7, 7]) part('round', axle + bolt, side * 34, 22, 1.6, 1.6, 1.6, '#b4ad8b');
          }
          // Repeating tread cleats and outer guide teeth make the tracks read at a glance.
          for (let i = 0; i < 12; i++) {
            const linkX = (i - 5.5) * 8.8;
            part('block', linkX, side * 26.2, 19.7, 2.1, 1.1, 12.8, '#74796b');
            part('block', linkX, side * 35.8, 9.5, 1.7, 2.2, 1.1, '#92917e');
          }
        }
        // Faceted hull, glacis, engine deck, driver station, lamps and rear stores.
        part('tankArmor', -2, 0, 25, 108, 20, 61, green);
        part('block', -37, 0, 31, 31, 10, 53, accent, 0, 1, -.15);
        part('block', 38, 0, 31, 26, 7, 49, dark);
        part('block', -39, 0, 36.7, 17, 1.5, 31, model === 'range_leopard2' ? '#a58f5e' : green);
        part('drum', -37, 0, 37.9, 10, 2, 11, dark);
        part('block', -38, 0, 39.1, 5, .8, 5, '#91a899');
        part('block', 31, 0, 34.1, 30, 2.2, 49, dark);
        for (let i = 0; i < 7; i++) {
          const ventY = (i - 3) * 6;
          part('block', 31, ventY, 35.5, 22, 1.1, 1.7, i % 2 ? accent : '#77806c');
        }
        for (const side of [-1, 1]) {
          part('block', -51, side * 15, 29, 2.6, 5, 7, '#f2d881');
          part('block', -51, side * 8, 28.5, 2.2, 4, 3, '#d0d2bc');
          part('block', 48, side * 17, 27, 3, 5, 7, '#bd4737');
          part('block', 43, side * 24, 30, 11, 9, 8, skirt[(side + 1) % 4]);
          part('block', 47, side * 29, 27, 7, 6, 3, dark);
          part('block', -49, side * 6, 14, 4, 5, 4, '#515b50');
        }
        part('block', 45, 0, 20, 5, 6, 47, dark);
        part('drum', 43, -13, 35, 8, 5, 8, '#595f54');
        part('drum', 43, 13, 35, 8, 5, 8, '#595f54');
        for (const side of [-1, 1]) part('block', 10, side * 30, 27, 20, 5, 2, skirt[(side + 2) % 4]);
        switch (model) {
          case 'range_t90':
            for (const dx of [-17, -5, 7, 19]) part('block', dx, -25, 27, 8, 12, 3, '#78846b');
            break;
          case 'range_leopard2':
            for (const dx of [-29, -3, 23]) part('block', dx, 0, 36, 9, 2, 64, dark);
            break;
          case 'range_challenger2':
            for (const dx of [-34, -14, 6, 26]) part('block', dx, 0, 33, 12, 3, 67, dx % 2 ? '#4a5646' : '#756d50');
            break;
          case 'range_type99':
            for (const dx of [-23, -8, 7, 22]) part('block', dx, 0, 32, 8, 3, 61, dx % 2 ? '#4c5c42' : '#9a9565');
            break;
          case 'range_k2':
            for (const dx of [-26, -7, 12, 31]) part('block', dx, 0, 32, 8, 3, 62, dx % 2 ? '#495545' : '#9f9468');
            break;
        }
        part('drum', 5, 0, 35.5, 46, 3, 46, '#353d39');
        if (vehicle?.wreck) return;
        aimTurret(5, 0);
        this.rangeTankTurret(model, part, green, dark, accent);
        return;
      }
      case 'royal_flagpole':
        part('drum', 0, 0, 4, 20, 8, 20, '#8c7d72');
        part('drum', 0, 0, 9, 14, 4, 14, '#c9ab73');
        this.royalFlag(x, y, 11 * scale, rot, scale, this.actorAlpha);
        return;
      case 'castle_steps': {
        const length = prop.len ?? 60;
        const width = prop.width ?? 100;
        const gold = prop.paint;
        const steps = Math.ceil(length / 13);
        const depth = length / steps;
        for (let i = 0; i < steps; i++) {
          const height = 2 + (steps - i - 1) * 1.45;
          const stepX = -length / 2 + (i + .5) * depth;
          const tread = gold ? (i % 2 ? '#bd8734' : gold) : (i % 2 ? '#a69b8e' : '#b8ac9e');
          part('block', stepX, 0, height / 2, depth, height, width, tread);
          part('block', stepX + depth / 2 - 1, 0, height, 2, .8, width, gold ? '#ffdc79' : '#d9c9ae');
          for (const side of [-1, 1]) part('block', stepX, side * (width / 2 - 3), height + 1,
            depth, 2, 6, gold ? '#e4aa42' : '#97764d');
        }
        return;
      }
      case 'freight_boxcar':
      case 'freight_flatcar': {
        // Both kinds share the reference boxcar silhouette; `paint` supplies the livery variant.
        const color = prop.paint ?? (kind === 'freight_boxcar' ? '#825344' : '#536963');
        part('block', 0, 0, 9, 154, 8, 36, '#403a33');
        for (const axle of [-54, -41, 41, 54]) {
          part('block', axle, 0, 5, 4, 4, 27, '#4d4941');
          for (const side of [-1, 1]) part('drum', axle, side * 11, 5, 10, 4, 10, '#353333', Math.PI / 2);
        }
        for (const side of [-1, 1]) part('block', side * 78, 0, 9, 10, 6, 7, '#53453b');
        part('block', 0, 0, 28, 145, 34, 38, color);
        part('block', 0, 0, 46, 151, 4, 42, '#616357');
        for (const side of [-1, 1]) {
          part('block', 0, side * 19, 28, 40, 31, 2, '#513d33');
          part('block', 0, side * 20, 28, 34, 27, 2, color);
          part('block', 0, side * 21, 29, 25, 2, 2, '#aa8a59');
          for (const dx of [-59, -36, 36, 59]) part('block', dx, side * 19, 28, 3, 32, 3, '#674a3e');
        }
        // Roof vents sit on the centre line, not scattered across the deck.
        for (const dx of [-38, 38]) {
          part('block', dx, 0, 50, 22, 8, 14, '#4a4d48');
          part('block', dx, 0, 55, 15, 4, 9, '#6f7167');
        }
        return;
      }
      case 'checkpoint_gate': {
        const red = '#ad3732', white = '#eee3c9';
        part('block', -49, 0, 4, 24, 8, 26, '#4a4842');
        part('block', -49, 0, 20, 15, 29, 16, red);
        part('block', -49, 0, 35, 15, 6, 16, '#5e5346');
        part('block', 49, 0, 15, 6, 29, 8, '#514b42');
        for (let i = 0; i < 9; i++) {
          part('block', -48 + i * 12, 0, 31, 12, 6, 5, i % 2 ? red : white);
        }
        return;
      }
      case 'water_barrier':
      case 'striped_barricade': {
        const { metal, edge, yellow, black } = BARRIER_FINISH;
        if (kind === 'water_barrier') {
          part('block', 0, 0, 3, 70, 6, 26, edge);
          part('block', 0, 0, 11, 70, 10, 22, metal);
          part('block', 0, 0, 18, 68, 5, 15, metal);
        } else {
          // 铸铁底座 + 竖立斜纹板。旧版是两根悬空横梁、条纹刷在横梁顶面上，
          // 俯视下就是一条 64 长的黄黑横杠，两端立柱又细，看着像一辆横放的皮卡。
          const boardBottom = 9.5, boardTop = 31;
          const faceBottom = boardBottom + 1.5, faceHeight = 18.5, faceWidth = 44.6;
          const faceZ = faceBottom + faceHeight / 2, faceV = 2.55;
          for (const side of [-1, 1]) {
            // 底座：宽铸铁板向前后探出，压住板子并“钉”在地上；上面再加一块亮色安装板
            part('block', side * 25.6, 1.5, 2.3, 13, 4.6, 20, edge);
            part('block', side * 25.6, 1.5, 5.2, 10, 1.8, 14, '#93a8b2');
            for (const dx of [-4, 4]) for (const dy of [-5, 5]) {
              part('block', side * 25.6 + dx, 1.5 + dy, 6.5, 2.4, .8, 2.4, '#4a5b64');
            }
            // 立柱 + 柱帽（立在板子两端外沿，俯视下能看到两条竖边）
            part('block', side * 25.6, 0, (boardTop + 5) / 2, 5.8, boardTop - 5, 5.8, metal);
            part('block', side * 25.6, 0, boardTop + 1, 7.6, 2, 7.6, edge);
            part('block', side * 25.6, 0, boardTop + 2.3, 4.4, 1.2, 4.4, '#a8bcc4');
          }
          // 板体：深色外框 → 内嵌板面（贴图盖在上面）→ 顶沿亮边 + 底沿暗边
          part('block', 0, 0, (boardTop + boardBottom) / 2, 49, boardTop - boardBottom, 4.6, edge);
          part('block', 0, faceV - .85, faceZ, faceWidth, faceHeight, 1.4, '#262f35');
          part('block', 0, 0, boardTop - .7, 49, 1.5, 4.9, '#a8bcc4');
          part('block', 0, 0, boardBottom + .8, 49, 1.6, 4.9, '#44555f');
          // 斜纹：整块板面一张 canvas 贴图贴在板面前方——斜纹被贴图边界裁掉，不会再溢出到板外
          if (this.actorAlpha >= .9) {
            const localX = -pivotX, localY = faceV - pivotY;
            this.stampMark(
              originX + scale * (localX * cosAssembly - localY * sinAssembly),
              originY + scale * (localX * sinAssembly + localY * cosAssembly),
              faceZ * scale + altitude, faceWidth * scale, faceHeight * scale, assembly);
          }
        }
        // 水马仍是顶面刷黄黑条；拒马自带上斜纹板，不再叠这一层。
        if (kind === 'water_barrier') {
          for (let i = 0; i < 8; i++) {
            const color = i % 2 ? yellow : black;
            part('block', (i - 3.5) * 7.5, 0, 20.8, 7.5, .7, 13, color);
            for (const side of [-1, 1]) part('block', (i - 3.5) * 7.5, side * 7.65, 18.5, 7.5, 4, .3, color);
          }
        }
        return;
      }
      case 'royal_flowerbed': {
        part('block', 0, 0, 4, 108, 8, 50, '#766959');
        part('block', 0, 0, 8, 101, 2, 43, '#564532');
        for (const side of [-1, 1]) {
          part('block', 0, side * 23, 9, 108, 4, 4, '#c3b391');
          part('block', side * 52, 0, 9, 4, 4, 46, '#c3b391');
        }
        const blooms = ['#e99ac5', '#f1d480', '#b870b2', '#f5b0a5', '#eee2bd'];
        for (let row = 0; row < 3; row++) {
          for (let column = 0; column < 6; column++) {
            const dx = (column - 2.5) * 15 + (row === 1 ? 3 : 0);
            const dy = (row - 1) * 12;
            const height = 13 + (row + column) % 3;
            part('crown', dx, dy, 10.5, 14, 6, 12, (row + column) % 2 ? '#698755' : '#456f4d');
            part('round', dx, dy, height, 8.5, 5.4, 8.5, blooms[(row * 2 + column) % blooms.length]);
            part('round', dx, dy, height + 2.4, 2.8, 1.6, 2.8, '#f5ce69');
          }
        }
        return;
      }
      case 'palace_fountain': {
        part('drum', 0, 0, 1.5, 150, 3, 110, '#a4916c');
        part('drum', 0, 0, 3, 145, 2, 105, '#748258');
        part('drum', 0, 0, 5, 116, 5, 88, '#ada18b');
        part('fountainBowl', 0, 0, 12, 114, 13, 86, '#d3c4a5');
        part('drum', 0, 0, 16.6, 101, 1, 74, '#569395');
        part('flutedColumn', 0, 0, 23, 27, 16, 27, '#ccbea2');
        part('fountainBowl', 0, 0, 32, 55, 14, 55, '#e0d2b4');
        part('drum', 0, 0, 37.7, 49, 1, 49, '#77aeb0');
        part('flutedColumn', 0, 0, 42, 14, 12, 14, '#d3c4a5');
        part('fountainBowl', 0, 0, 50, 27, 10, 27, '#e0d2b4');
        part('drum', 0, 0, 54, 24, 1, 24, '#83b4b0');
        const cycle = this.animT * 1.3;
        for (let i = 0; i < 4; i++) {
          const angle = Math.PI / 4 + i * Math.PI / 2;
          const dx = Math.cos(angle) * 25, dy = Math.sin(angle) * 25;
          part('drum', dx, dy, 27, 1.8, 21, 1.8, '#c6ebe4', 0, .55);
          const ripple = ((cycle * .48 + i / 4) % 1);
          part('ring', dx, dy, 17.3, 5 + ripple * 14, 1.4, 5 + ripple * 14, '#cbede4', 0, (1 - ripple) * .8);
          const phase = (cycle + i / 4) % 1;
          part('round', Math.cos(angle) * phase * 11, Math.sin(angle) * phase * 11,
            55 + 48 * phase * (1 - phase), 2.3, 5, 2.3, '#d7f1ec');
        }
        return;
      }
      case 'greek_column':
        part('block', 0, 0, 3, 48, 6, 48, '#ac9a80');
        part('block', 0, 0, 8, 40, 5, 40, '#d1c1a6');
        part('drum', 0, 0, 12, 34, 4, 34, '#dfd0b2');
        part('flutedColumn', 0, 0, 46, 29, 66, 29, '#e0d2b6');
        part('drum', 0, 0, 79.5, 27, 3, 27, '#bcac90');
        part('drum', 0, 0, 83, 34, 5, 34, '#d9cbae');
        part('block', 0, 0, 88, 37, 5, 37, '#e5d8bc');
        return;
      case 'triumphal_arch': {
        const stone = '#d6c6a9', trim = '#eadbbe', shade = '#aa967b';
        for (const side of [-1, 1]) {
          const pier = side * 94;
          part('block', pier, 0, 4, 64, 8, 76, shade);
          part('block', pier, 0, 11, 58, 6, 70, trim);
          for (let i = 0; i < 5; i++) {
            part('block', pier, 0, 21.6 + i * 15.7, 54, 15.2, 58, i % 2 ? '#c3b394' : stone);
          }
          for (const face of [-1, 1]) {
            part('block', pier, face * 31, 16, 30, 7, 10, trim);
            part('flutedColumn', pier, face * 31, 51, 21, 65, 17, trim);
            part('block', pier, face * 31, 85, 29, 6, 13, trim);
          }
          part('block', pier, 0, 90, 57, 5, 65, shade);
        }
        part('archSpandrel', 0, 0, 91, 92, 92, 54, stone);
        for (let i = 0; i < ARCH_STONES; i++) {
          const angle = (i - (ARCH_STONES - 1) / 2) * Math.PI / ARCH_STONES;
          const keystone = i === (ARCH_STONES - 1) / 2;
          part('archStone', 0, 0, 91, 92, 92, keystone ? 67 : 58,
            keystone ? trim : i % 2 ? '#c0ae92' : stone, 0, 1, angle);
        }
        part('block', 0, 0, 188, 244, 12, 62, shade);
        part('block', 0, 0, 204, 242, 22, 62, stone);
        part('block', 0, 0, 218, 252, 6, 71, trim);
        for (const face of [-1, 1]) {
          part('block', 0, face * 31.5, 204, 91, 15, 3, '#99846b');
          part('block', 0, face * 33.5, 204, 85, 10, 2, '#c5b08d');
          for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
            part('block', side * (61 + 15 * i), face * 31.5, 209, 6, 7, 3, trim);
          }
        }
        return;
      }
      case 'fountain': {
        part('drum', 0, 0, 3, 84, 6, 72, '#626962');
        part('drum', 0, 0, 9, 78, 8, 66, '#8d8f81');
        part('drum', 0, 0, 13, 82, 4, 70, '#c4bfaa');
        part('drum', 0, 0, 15, 71, 1.8, 59, '#408595');
        part('drum', 0, 0, 16, 62, .8, 50, '#61a9b2');
        const cycle = this.animT * .62 + (x % 97) / 97;
        for (const offset of [0, .5]) {
          const phase = (cycle + offset) % 1;
          const diameter = 23 + phase * 39;
          part('ring', 0, 0, 16.8, diameter, 2, diameter * .79, '#d2f3e9', 0, (1 - phase) * .76);
        }
        part('drum', 0, 0, 19, 22, 10, 20, '#8b9081');
        part('drum', 0, 0, 24, 25, 3, 22, '#c2baa3');
        part('round', 0, 2, 30, 19, 12, 20, '#e9ba43');
        part('round', 0, 8, 37, 13, 13, 12, '#ffdb66');
        part('round', 0, 14, 34, 8, 3, 6, '#ce7535');
        for (const side of [-1, 1]) part('round', side * 3, 12, 39, 1.8, 2.2, 1.8, '#332822');
        for (let stream = 0; stream < 4; stream++) {
          const angle = (stream + .5) * Math.PI / 2;
          for (const delay of [0, .34, .68]) {
            const phase = (cycle * 2 + delay + stream * .09) % 1;
            const reach = 9 + phase * 17;
            const height = 23 - phase * 6 + 35 * phase * (1 - phase);
            part('round', Math.cos(angle) * reach, Math.sin(angle) * reach, height,
              2.8 - phase, 3.6 - phase, 2.8 - phase, '#bde8ed', 0, .85 - phase * .24);
          }
        }
        return;
      }
      case 'duck_king_statue':
        part('block', 0, 0, 3, 62, 6, 62, '#5f594d');
        part('block', 0, 0, 11, 51, 10, 51, '#807563');
        part('block', 0, 0, 17, 57, 4, 57, '#c4b69a');
        part('block', 0, 26, 11, 23, 7, 1, '#ad8948');
        part('block', 0, 26.7, 11, 14, 1.1, .6, '#dfc48b');
        part('crown', 0, -16, 29, 20, 17, 17, '#a8792a');
        part('round', 0, -4, 31, 40, 26, 34, '#c39638');
        for (const side of [-1, 1]) {
          part('round', side * 16, -1, 33, 11, 17, 21, '#e3b54e');
          part('round', side * 8, 16, 51, 3.1, 3.3, 3.1, '#654722');
          part('round', side * 9, 18, 22, 11, 4, 10, '#b97a2c');
        }
        part('round', 0, 8, 49, 26, 25, 22, '#edc15a');
        part('round', 0, 20, 46, 15, 6, 12, '#ad6428');
        part('drum', 0, 8, 61, 25, 5, 22, '#a46d24');
        part('drum', 0, 8, 63, 24, 2, 21, '#ebba46');
        for (const dx of [-9, 0, 9]) part('crown', dx, 9, dx ? 67 : 70, 9, dx ? 11 : 16, 9, '#ffdb6d');
        part('crown', 0, 18, 64, 5, 6, 3, '#994943');
        return;
      case 'royal_lantern':
        part('block', 0, 0, 4, 18, 8, 18, '#756452');
        part('drum', 0, 0, 18, 6, 22, 6, '#633e2c');
        part('block', 0, 0, 35, 16, 19, 16, '#ef9740');
        for (const dx of [-7, 7]) for (const dy of [-7, 7]) part('block', dx, dy, 35, 2, 22, 2, '#713c2d');
        part('crown', 0, 0, 47, 23, 10, 23, '#ad542e');
        return;
      case 'king_vault_gate':
        for (const dx of [-52, 52]) {
          part('block', dx, 0, 20, 16, 40, 14, '#625846');
          part('block', dx, -7, 24, 6, 35, 2, '#b99752');
        }
        part('block', 0, 0, 45, 120, 10, 17, '#817057');
        part('block', 0, 0, 51, 116, 4, 20, '#d5b86e');
        part('drum', 0, 0, 56, 11, 6, 11, '#edd28a');
        return;
      case 'rune_pillar':
        part('block', 0, 0, 5, 29, 10, 29, '#665f57');
        part('block', 0, 0, 30, 18, 44, 18, '#91877b');
        part('crown', 0, 0, 54, 22, 15, 22, '#b4936d');
        for (const z of [22, 32, 42]) part('block', 0, 9.5, z, 9, 2, 1, '#dbaaeb');
        return;
      case 'stone_lion':
        part('block', 0, 0, 5, 32, 10, 50, '#777166');
        part('round', 0, -5, 21, 24, 23, 35, '#aaa08d');
        part('crown', 0, 10, 32, 25, 25, 21, '#817763');
        part('crown', 0, 15, 32, 17, 17, 17, '#c1b29a');
        for (const side of [-1, 1]) {
          part('crown', side * 10, 11, 42, 10, 10, 10, '#918774');
          part('round', side * 5, 22, 39, 3.5, 4, 3, '#373630');
        }
        part('crown', 0, 23, 35, 11, 8, 8, '#c1b29a');
        part('round', 0, 28, 36, 3.8, 2.8, 3.8, '#51483d');
        for (const dx of [-8, 8]) part('block', dx, 15, 13, 8, 7, 14, '#b4a694');
        return;
      case 'rope_coil':
        for (const z of [3, 6, 9]) part('ring', 0, 0, z, 35 - z, 12, 33 - z, '#bb925d');
        part('block', 9, 8, 2, 19, 3, 4, '#8f683f');
        return;
      case 'buoy':
        part('drum', 0, 0, 5, 23, 10, 23, '#813f32');
        part('crown', 0, 0, 15, 20, 22, 20, '#cf5b3e');
        part('drum', 0, 0, 21, 12, 4, 12, '#f6dda7');
        return;
      case 'pipe_run':
        for (const dy of [-5, 5]) {
          part('block', 0, dy, 8, 88, 7, 7, '#756452');
          for (const dx of [-35, 0, 35]) part('block', dx, dy, 7, 5, 12, 8, '#bd8659');
        }
        return;
      case 'cargo_net':
        // The net sits over a small load, with visible rope crossing the crown.
        part('block', 0, 0, 5, 48, 5, 39, '#584a37');
        part('block', -8, -3, 13, 21, 16, 25, '#657153');
        part('block', 9, 3, 12, 22, 14, 25, '#746345');
        part('crown', 0, 0, 19, 32, 13, 29, '#8b7753');
        for (const dx of [-17, -9, 0, 9, 17]) part('block', dx, 0, 25.5, 2.2, 2, 37, '#c3a36b');
        for (const dy of [-13, -6, 2, 10, 16]) part('block', 0, dy, 25.5, 49, 2, 2.2, '#c3a36b');
        // Two diagonal lashings make the woven cover readable at game scale.
        this.stamp('block', x, y, 27, 2.6 * scale, 2.2 * scale, 55 * scale, '#d3b37a', rot + Math.PI / 4);
        this.stamp('block', x, y, 27, 2.6 * scale, 2.2 * scale, 55 * scale, '#d3b37a', rot - Math.PI / 4);
        return;
      case 'water_bucket':
        part('drum', 0, 0, 8, 22, 15, 22, '#815a37');
        part('drum', 0, 0, 16, 25, 6, 25, '#9b7147');
        part('ring', 0, 0, 19, 24, 2, 24, '#8e9891');
        part('drum', 0, 0, 20, 16, 1.2, 16, '#355e67');
        for (const z of [5, 15]) part('ring', 0, 0, z, z === 5 ? 23 : 25, 1.4, z === 5 ? 23 : 25, '#b5a17a');
        for (const dx of [-8, 8]) part('block', dx, 0, 11, 2, 14, 2, '#d1b07a');
        return;
      case 'trash_bin':
        part('drum', 0, 0, 13, 24, 25, 24, '#3d6862');
        part('drum', 0, 0, 26, 28, 5, 28, '#314b48');
        part('block', 0, -3, 29, 11, 1.5, 7, '#202f2c');
        part('block', -10, 0, 8, 2, 9, 2, '#b9a888');
        part('block', 10, 0, 8, 2, 9, 2, '#b9a888');
        return;
      case 'mailbox':
        part('drum', 0, 2, 10, 5, 20, 5, '#5c5140');
        part('block', 0, 0, 26, 25, 20, 21, '#3d7180');
        part('crown', 0, -1, 37, 27, 5, 23, '#547f87');
        part('block', 0, -10.5, 27, 12, 2, 2, '#263a3c');
        part('block', 14, 0, 28, 8, 2, 2, '#a94a3c');
        part('block', 14, 0, 34, 2, 11, 2, '#c65442');
        return;
      case 'bench_park':
        for (const dy of [-7, 0, 7]) part('block', 0, dy, 17, 54, 3, 5, dy === 0 ? '#a87e4e' : '#916940');
        for (const dx of [-21, 21]) {
          part('block', dx, 5, 7, 4, 14, 4, '#4c4b3d');
          part('block', dx, -7, 16, 4, 23, 4, '#554a39');
        }
        for (const dy of [-11, -4]) part('block', 0, dy, 31, 54, 4, 4, '#a77b49');
        return;
      case 'wood_bridge': {
        const length = prop.len ?? 180, width = prop.width ?? 70;
        part('block', 0, 0, 4, length, 7, width, '#60442c');
        const plankCount = Math.max(8, Math.floor(length / 13));
        const plankSpacing = length / plankCount;
        for (let i = 0; i < plankCount; i++) {
          const dx = -length / 2 + plankSpacing * (i + .5);
          const tone = i % 3 === 0 ? '#aa8050' : i % 3 === 1 ? '#987147' : '#b28a55';
          part('block', dx, 0, 9, plankSpacing - 1.5, 3, width - 8, tone);
          part('block', dx, 0, 10.8, 1, .7, width - 8, '#c49c66');
        }
        for (const side of [-1, 1]) {
          part('block', 0, side * (width / 2 - 3), 11, length, 6, 6, '#6f4e31');
          for (let dx = -length / 2 + 16; dx < length / 2; dx += 42)
            part('block', dx, side * (width / 2 - 3), 14, 5, 12, 6, '#775638');
        }
        return;
      }
        return;
      case 'ingot_stack':
        for (const dy of [-10, 0, 10]) part('block', 0, dy, 4, 44, 8, 9, '#666968');
        for (const dy of [-5, 5]) part('block', 0, dy, 11, 35, 6, 9, '#a7a49a');
        return;
      case 'spore_pod':
        for (const dx of [-9, 0, 9]) {
          part('drum', dx, dx * .4, 8, 4, 16, 4, '#767440');
          part('crown', dx, dx * .4, dx ? 14 : 22, 14, dx ? 16 : 25, 14, '#9d803c');
          part('round', dx, dx * .4, dx ? 20 : 30, 4, 4, 4, '#dfd978');
        }
        return;
      case 'cattail':
        for (const dx of [-9, 0, 8]) {
          part('drum', dx, dx * .45, 10, 2, 20, 2, '#738655');
          part('drum', dx, dx * .45, 22 + dx * .3, 4, 10, 4, '#815c3a');
        }
        return;
      case 'well':
        part('drum', 0, 0, 10, 48, 20, 48, '#8c8981');
        part('drum', 0, 0, 21, 42, 4, 42, '#b2a796');
        part('drum', 0, 0, 24, 34, 2, 34, '#395960');
        for (const dx of [-17, 17]) part('block', dx, 0, 34, 4, 29, 4, '#795639');
        part('block', 0, 0, 48, 41, 5, 6, '#a4774e');
        return;
      case 'bus_stop':
        for (const dx of [-32, 32]) part('block', dx, -12, 22, 5, 44, 5, '#546565');
        part('block', 0, -13, 25, 64, 28, 3, '#6c8c88');
        part('block', 0, 0, 45, 76, 6, 36, '#526e70');
        part('block', 0, 3, 16, 49, 5, 11, '#aa895b');
        part('block', 29, 15, 26, 12, 12, 3, '#eacb74');
        // 站牌：蓝底 + 暖色线路条，俯视下也容易辨认
        part('drum', 30, -16, 20, 4, 40, 4, '#3e4a4c');
        part('block', 30, -16, 37, 19, 18, 3, '#285b6b');
        part('block', 30, -16, 39, 13, 4, 3.5, '#f2d995');
        part('block', 30, -16, 32, 9, 3, 3.5, '#9fd8e0');
        return;
      case 'signpost': {
        part('drum', 0, 0, 3, 13, 6, 13, '#665b46');
        part('block', 0, 0, 27, 5, 52, 5, '#79694e');
        const boards = [
          { z: 46, dy: 9, w: 50, h: 11, col: '#2e7d72' },
          { z: 34, dy: -11, w: 42, h: 10, col: '#a56f3c' },
        ];
        for (const board of boards) {
          part('block', 0, board.dy, board.z, board.w, board.h, 3, board.col);
          block(-board.w / 2 - 3, board.dy, board.z, 10, 10, 3, board.col, rot + Math.PI / 4);
          block(board.w / 2 + 3, board.dy, board.z, 10, 10, 3, board.col, rot + Math.PI / 4);
          part('block', 0, board.dy, board.z + 1.8, board.w * .55, 2.6, 3.5, '#e8d7a4');
        }
        return;
      }
      case 'laundry_line':
        for (const dx of [-30, 30]) part('block', dx, 0, 18, 4, 36, 4, '#6d553c');
        part('block', 0, 0, 34, 62, 1.5, 1.5, '#b79a72');
        for (const [dx, color] of [[-16, '#e3cfaa'], [0, '#a6584b'], [17, '#92ada0']] as const)
          part('block', dx, 0, 27, 12, 15, 2, color);
        return;
      case 'lava_pool':
      case 'lava_fissure': {
        const pool = kind === 'lava_pool';
        const width = pool ? 134 : 118, depth = pool ? 98 : 35;
        part('groundPatch', 0, 0, .8, width + 20, 1, depth + 23, '#272124');
        part('groundPatch', 0, 0, 1.3, width, 1, depth, '#87361e');
        part('groundPatch', 0, 0, 1.6, width * .91, 1, depth * .83, '#de5425');
        const drift = this.animT * 1.25 + x * .03;
        this.stampGlow('groundPatch', x, y, 2.05, width * scale * .93, 1, depth * scale * .85,
          '#ff6330', rot, .12 + .06 * Math.sin(drift));
        const fragments = pool ? 10 : 7;
        for (let i = 0; i < fragments; i++) {
          const a = i * Math.PI * 2 / fragments;
          part('crown', Math.cos(a) * width * .46, Math.sin(a) * depth * .44,
            2.5, 11 + i % 3 * 5, 7 + i % 3 * 3, pool ? 12 : 8, i % 2 ? '#493335' : '#29252a');
        }
        for (let i = 0; i < (pool ? 6 : 3); i++) {
          const a = i * 2.4 + drift * .22;
          const dx = Math.cos(a) * width * .27, dy = Math.sin(a) * depth * .26;
          part('groundPatch', dx, dy, 2.2, 14 + 5 * (i % 3), 1, 5 + Math.sin(drift + i) * 1.8, '#ffc45e');
          if (i % 2) continue;
          const progress = (drift * .47 + i * .39) % 1;
          this.stampGlow('crown', x + dx * scale + progress * 11, y + dy * scale - progress * 7, 4 + progress * 29,
            2.7, 2.7, 2.7, '#ff9b4a', 0, (1 - progress) * .85);
        }
        if (pool) for (let i = 0; i < 5; i++) {
          const a = i * 2.39996 + .38;
          part('groundPatch', Math.cos(a) * width * .36, Math.sin(a) * depth * .34,
            2.5, 21 + i * 2, 1, 8 + i * 2, i % 2 ? '#74402d' : '#4f302a');
        }
        return;
      }
      case 'basalt_spires': {
        part('groundPatch', 0, 0, .8, 75, 1, 56, '#2e272b');
        for (let i = 0; i < 5; i++) {
          const a = i * 2.39996;
          const r = i ? 17 : 0;
          const height = [39, 22, 30, 16, 25][i];
          part('drum', Math.cos(a) * r, Math.sin(a) * r, height * .47, 16, height, 16,
            i % 2 ? '#53464a' : '#39363d');
          part('crown', Math.cos(a) * r, Math.sin(a) * r, height - 2, 16, 9, 16, '#5b4c4f');
        }
        return;
      }
      case 'steam_vent': {
        part('groundPatch', 0, 0, .9, 46, 1, 37, '#30282a');
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5;
          part('crown', Math.cos(a) * 11, Math.sin(a) * 9, 3, 11, 9, 9, '#5b4240');
        }
        for (let i = 0; i < 4; i++) {
          const age = (this.animT * .43 + i / 4 + (x % 71) / 71) % 1;
          part('round', age * 35, age * 17, 5 + age * 68, 9 + age * 24, 8 + age * 15, 11 + age * 20,
            '#9d8780', 0, (1 - age) * .42);
        }
        return;
      }
    }
    if(['delivery_truck','pickup_truck','dump_truck','container_truck','flatbed'].includes(kind)) {
      const cargo=kind==='dump_truck'?'#bd942c':kind==='pickup_truck'?'#3679ad':kind==='delivery_truck'?'#d8d2c0':'#7e7969';
      const truckW=kind==='pickup_truck'?46:54, truckL=kind==='flatbed'?104:124;
      for(const side of [-1,1]) for(const along of [-.31,.31]) {
        const wheel=side*truckW*.48, offset=along*truckL;
        this.stamp('drum',x+wheel*Math.cos(rot)-offset*Math.sin(rot),y+wheel*Math.sin(rot)+offset*Math.cos(rot),7,14*scale,12*scale,20*scale,'#292b2b',rot);
      }
      block(0,kind==='flatbed'?17:0,13,truckW,16,truckL,cargo);
      block(0,-truckL*.28,24,truckW*.82,15,truckL*.34,kind==='container_truck'?'#677b68':kind==='delivery_truck'?'#eee5cc':'#477eae');
      block(0,-truckL*.39,32,truckW*.68,11,3,'#263642');
      if (kind === 'container_truck') {
        this.shippingContainer(x - sin * 24 * scale, y + cos * 24 * scale, rot + Math.PI / 2,
          72 * scale, 48 * scale, 28 * scale, 19, Math.round(x), this.actorAlpha);
      }
      if(kind==='dump_truck')block(0,truckL*.22,28,truckW*.72,12,truckL*.36,'#c8982d');
      block(-truckW*.36,-truckL*.28,12,4,8,truckL*.48,'#ece3cb');
      block(truckW*.36,-truckL*.28,12,4,8,truckL*.48,'#ece3cb');
      return;
    }
    if(kind==='egg_nest'||kind==='nest_cluster') {
      const radius=(kind==='egg_nest'?27:48)*scale;
      this.stamp('round',x,y,4,radius*2,7,radius*1.45,'#725638',rot);
      for(let i=0;i<7;i++) {
        const a=i*Math.PI*2/7, px=x+Math.cos(a)*radius*.68,py=y+Math.sin(a)*radius*.48;
        this.stamp('drum',px,py,8,5*scale,8*scale,24*scale,'#957047',a);
      }
      for(let i=0;i<3;i++)this.stamp('round',x+(i-1)*radius*.4,y+((i%2)-.5)*radius*.22,13,13*scale,18*scale,11*scale,'#f1dfad');
      if (kind === 'egg_nest') {
        contactShadow(54, 39);
        part('block', -12, 11, 10.2, 13, 1, 2.3, '#c69d63', 0, 1, .17);
        part('block', 12, 9, 10.2, 12, 1, 2.1, '#bb905a', 0, 1, -.2);
      }
      return;
    }
    if(kind==='barrels') { for(let i=0;i<3;i++)this.stamp('drum',x+(i-1)*15*scale,y+(i%2)*7*scale,11,15*scale,23*scale,15*scale,i===1?'#52615c':'#934e3a',rot); return; }
    if (kind === 'fighter_jet' || kind === 'fighter_jet_parked') {
      const parked = kind === 'fighter_jet_parked' || (vehicle !== undefined && altitude < 10);
      const hull = vehicle?.wreck ? '#534740' : parked ? '#778588' : '#929ea3';
      const wing = vehicle?.wreck ? '#49423c' : parked ? '#64767b' : '#788991';
      this.stamp('round', x, y + 3, .45, 110 * scale, .7, 102 * scale, '#303b3c', rot, this.actorAlpha * .32);
      part('fighterHull', 0, 0, 16, 1, .78, 1, hull);
      part('fighterGlove', 0, 0, 16, 1, 1, 1, hull);
      part(vehicle?.wreck ? 'fighterWingRoot' : 'fighterWing', 0, 0, 15, 1, 1, parked && !vehicle?.wreck ? .81 : 1, wing);
      part('fighterTail', 0, 0, 14, 1, 1, 1, wing);
      part('round', 0, -25, 23, 14, 12, 33, '#344c58');
      part('round', -1.7, -29, 28, 5, 2, 22, '#799ca5');
      for (const side of [-1, 1]) {
        part('round', side * 10.5, 28, 14, 16, 13, 53, '#69777c');
        part('block', side * 11, 1, 15, 10, 7, 3, '#333f45');
        part('drum', side * 10.5, 49, 14, 12, 10, 12, '#525b5b', Math.PI / 2);
        part('drum', side * 10.5, 54, 14, 8, 2, 8, '#303334', Math.PI / 2);
        part('fighterFin', side * 11.5, 0, 18, 1, 1, 1, '#59696e');
        if (!vehicle?.wreck) part('block', side * 49, parked ? 19 : 25, 17, 6, 1.8, 4, side < 0 ? '#a84b3b' : '#4e785f');
        part('block', side * 14, 21, 7, 2.5, 10, 3, '#687073');
        part('drum', side * 14, 21, 3.6, 7, 3, 7, '#303738', 0, Math.PI / 2);
      }
      part('block', 0, -31, 7, 2.5, 10, 3, '#687073');
      part('drum', 0, -31, 3.4, 6, 3, 6, '#303738', 0, Math.PI / 2);
      return;
    }
    if(kind==='rowboat'||kind==='fishing_boat'||kind==='speedboat') {
      // Keep the former 38x93 footprint while replacing the slab with a low-poly,
      // double-pointed shell and a recessed cockpit shared by all three boats.
      const hullW=Math.max(18/scale,38), hullL=Math.max(54/scale,93);
      const hullColor=kind==='rowboat'?'#795b3e':kind==='fishing_boat'?'#496c70':'#d1d4ca';
      const insideColor=kind==='rowboat'?'#51402e':kind==='fishing_boat'?'#263f43':'#263b43';
      part('boatHull',0,0,7,hullW,12,hullL,hullColor);
      part('boatInterior',0,0,7,hullW,12,hullL,insideColor);
      if(kind==='rowboat') {
        // Two simple cross-benches make the open wooden interior easy to read.
        for(const dy of [-14,13])part('block',0,dy,9,25,3,3,'#bd9560');
        for(const side of [-1,1])part('block',side*14,0,8,2,2,42,'#9f784b');
      } else if(kind==='fishing_boat') {
        // Small raised helm cabin, pale roof and windshield distinguish the work boat.
        part('block',0,-16,13,15,10,19,'#3e5e61');
        part('block',0,-16,18.5,17,2,21,'#b8b7a1');
        part('block',0,-6.5,15,11,5,2.2,'#91b8bd');
        part('block',0,12,9,24,3,3,'#b28d5c');
        part('block',-14,0,8,2,1.5,42,'#c3a06a');
        part('block',14,0,8,2,1.5,42,'#c3a06a');
      } else {
        // Sport-boat cockpit and bright twin pinstripes, with a low front screen.
        for(const side of [-1,1])part('block',side*13,0,8,2.2,1.5,46,'#c1493a');
        part('block',0,-15,12,15,7,17,'#263e49');
        part('block',0,-8.5,17,14,5,2.4,'#86bac4');
        part('block',0,3,9,13,2.5,6,'#647c80');
      }
      return;
    }
    if(kind==='hangar') {
      // Arch-roof hangar: tall shell, ribbed roof segments and a lit door mouth.
        const w=128,d=80,wallH=52;
      block(0,0,wallH/2,w,wallH,d,'#7d838a');
      const ribs=5;
      for(let i=0;i<ribs;i++) {
        const f=(i+.5)/ribs;
        block(0,0,wallH+Math.sin(Math.PI*f)*34*scale,w*(1/ribs),10*scale,d,'#5f666e');
      }
      block(0,-d*.48,wallH*.4,w*.7,wallH*.8,6,'#33383d');
      this.stampGlow('disc',x,y-d*.46,2,w*.62,4,w*.5,'#ffe9a8',rot,.35);
      return;
    }
    if(kind==='furnace_vent') {
      this.stamp('drum',x,y,16,30*scale,32*scale,30*scale,'#3d3330',rot);
      this.stamp('drum',x,y,34,20*scale,8*scale,20*scale,'#6e4a3a',rot);
      const flicker=.55+.4*Math.sin(this.animT*9+x);
      this.stampGlow('disc',x,y,40*scale,26*scale,10*scale,26*scale,'#ff7b2e',rot,flicker);
      return;
    }
    if(kind==='frost_pylon') {
      this.stamp('crown',x,y,scale*20,scale*26,scale*64,scale*26,'#a8d8e8',rot);
      this.stamp('crown',x,y,scale*52,scale*14,scale*22,scale*14,'#d7f4ff',rot);
      this.stampGlow('disc',x,y,3,34*scale,3,34*scale,'#7fd8ef',rot,.3);
      return;
    }
    if(kind==='snow_drift') { this.stamp('round',x,y,7,84*scale,14*scale,58*scale,'#e9f2f5',rot); return; }
    if(kind==='stone_bridge') {
      const length = prop.len ?? 270, width = prop.width ?? 80;
      part('block', 0, 0, 3, length, 6, width, '#9c9487');
      const slabs = Math.ceil(length / 15);
      for (let i = 0; i < slabs; i++) {
        part('block', ((i + .5) / slabs - .5) * length, 0, 6, length / slabs - .75, 1.5,
          width - 10, i % 2 ? '#b6ad9b' : '#c3b9a6');
      }
      for (const side of [-1, 1]) {
        part('block', 0, side * (width / 2 - 3), 9, length, 8, 5, '#897e71');
        part('block', 0, side * (width / 2 - 3), 13, length, 2, 6, '#cfc1aa');
      }
      return;
    }
    if(kind==='radar_station') {
      block(0,0,18,46*scale,36*scale,46*scale,'#5b626a');
      this.stamp('drum',x,y,44,7*scale,34*scale,7*scale,'#464d55',rot);
      const sweep=this.animT*1.4;
      this.stamp('block',x+Math.cos(sweep)*16,y+Math.sin(sweep)*16,66,34*scale,5*scale,26*scale,'#c9d4da',sweep);
      this.stampGlow('disc',x+Math.cos(sweep)*30,y+Math.sin(sweep)*30,66,16*scale,5,16*scale,'#7fd8ef',sweep,.5);
      return;
    }
    if(kind==='missile_rack') {
      block(0,0,10,40*scale,20*scale,30*scale,'#54595f');
      for(let i=0;i<3;i++)this.stamp('drum',x+(i-1)*11*scale,y,26,8*scale,26*scale,8*scale,'#6e7a4f',rot+Math.PI/12);
      return;
    }
    if (kind === 'sandbag_wall') {
      this.sandbagWall(x, y, rot, 68 * scale, 40 * scale, 26 * scale, this.actorAlpha);
      return;
    }
    if (kind === 'fuel_tank') {
      part('block', 0, 0, 2, 44, 4, 52, '#555955');
      for (const dy of [-15, 15]) {
        part('block', 0, dy, 8, 32, 10, 7, '#4a514d');
        part('horizontalDrum', 0, dy, 25, 37, 37, 3, '#62685e');
      }
      part('horizontalDrum', 0, 0, 25, 35, 35, 40, '#929982');
      for (const side of [-1, 1]) {
        part('round', 0, side * 19, 25, 35, 35, 14, '#a7ac93');
        // Diagonal hazard placard on each visible side of the tank.
        part('block', side * 17.25, 0, 25, 1.6, 11, 11, '#494534', Math.PI / 4);
        part('block', side * 18.25, 0, 25, 1.2, 8.3, 8.3, '#edb43d', Math.PI / 4);
        part('block', side * 19, 0, 26.4, .9, 4, 1.4, '#483c31');
        part('block', side * 19, 0, 22.9, .9, 1.4, 1.4, '#483c31');
      }
      part('drum', 0, -7, 43, 12, 3, 12, '#555e54');
      part('drum', 0, -7, 45, 9, 2, 9, '#cdba7c');
      part('drum', 0, 10, 44, 4, 8, 4, '#68726c');
      part('drum', 0, 10, 48, 9, 2, 9, '#aa4d39');
      return;
    }
    if(kind==='antenna_mast') {
      this.stamp('drum',x,y,44,4*scale,88*scale,4*scale,'#9aa0a8',rot);
      for(let i=1;i<=3;i++) {
        const z=18*i;
        block(0,0,z,34*scale-i*8*scale,3,4*scale,'#7e858d',rot);
        block(0,0,z,4*scale,3,34*scale-i*8*scale,'#7e858d',rot);
      }
      const blink=(Math.sin(this.animT*4+x)>0)?1:.15;
      this.stampGlow('round',x,y,92*scale,7,7,7,'#ff5a4a',rot,blink);
      return;
    }
    if(kind==='street_lamp') {
      this.stamp('drum',x,y,26,6*scale,52*scale,6*scale,'#5a6068',rot);
      block(6*scale,0,52*scale,16*scale,5*scale,4*scale,'#5a6068',rot);
      this.stampGlow('disc',x+10*scale,y,54*scale,15*scale,6,15*scale,'#ffe9a8',rot,.65);
      return;
    }
    if (kind === 'transport_plane') {
      const body = vehicle?.wreck ? '#514740' : '#84908b';
      const wing = vehicle?.wreck ? '#49423c' : '#737e77';
      this.stamp('round', x, y + 4, .45, 147 * scale, .7, 151 * scale, '#303b38', rot, this.actorAlpha * .34);
      part('cargoHull', 0, 0, 25, 1, .90, 1, body);
      part(vehicle?.wreck ? 'cargoWingRoot' : 'cargoWing', 0, 0, 37, 1, 1, 1, wing);
      part('cargoTail', 0, 0, 35, 1, 1, 1, wing);
      part('cargoFin', 0, 0, 34, 1, 1, 1, '#64716b');
      part('round', 0, -65, 32, 22, 8, 18, '#3b5057');
      part('block', 0, -67, 36.3, 2, 1, 13, body);
      part('block', 0, 60, 20, 10, 2, 26, '#5f6d64', .29);
      for (const side of [-1, 1]) {
        if (!vehicle?.wreck) for (const [dx, dy] of [[34, -19], [63, -16]]) {
          part('round', side * dx, dy, 33, 13, 13, 34, '#626f6b');
          part('drum', side * dx, dy - 18, 33, 7, 8, 7, '#425252', Math.PI / 2);
          const spin = vehicle?.propeller ?? 0;
          part('block', side * dx, dy - 22, 33, 26, 2, 2, '#3b4546', 0, 1, spin);
          part('block', side * dx, dy - 22, 33, 2, 26, 2, '#3b4546', 0, 1, spin);
          for (const tip of [-1, 1]) part('block', side * dx + tip * Math.cos(spin) * 12, dy - 22,
            33 + tip * Math.sin(spin) * 12, 3, 2, 2.5, '#b39a5e', 0, 1, spin);
        }
        part('round', side * 14, 12, 15, 12, 13, 37, '#69746a');
        for (const dy of [9, 20]) part('drum', side * 13, dy, 5, 10, 5, 10, '#333a39', 0, Math.PI / 2);
        if (!vehicle?.wreck) part('block', side * 83, -11, 38, 5, 2.5, 4, side === 1 ? '#4f826e' : '#9d4f41');
      }
      part('block', 0, -49, 8, 3, 12, 4, '#727971');
      part('drum', 0, -49, 4.5, 9, 5, 9, '#333a39', 0, Math.PI / 2);
      return;
    }
    if (kind === 'parked_jeep') {
      this.parkedCover(x, y, rot, 34 * scale, 58 * scale, scale, this.actorAlpha);
      return;
    }
    if(kind==='ice_block'||kind==='ice_crystal') { this.stamp('crown',x,y,scale*15,scale*38,scale*50,scale*35,kind==='ice_block'?'#9bd1d8':'#c4f4f0',rot);return; }
    if (kind === 'crate_stack') {
      // 橄榄绿毡布军用箱：奶油缝线 + 四颗黄铜纽扣，不再是美漫金属箱。
      const felt = '#5c704a', thread = '#dfd0a9', button = '#d9c89d';
      contactShadow(76, 32);
      for (let i = 0; i < 3; i++) {
        const dx = (i - 1) * 22, z = 10 + (i === 1 ? 18 : 0);
        block(dx, 0, z, 30, 22, 28, felt);
        for (const side of [-1, 1]) block(dx + side * 12, 0, z, 3, 24, 30, thread);
        block(dx, 0, z + 11, 31, 3, 29, '#72865b');
        for (let u = -9; u <= 9; u += 6) block(dx + u, 0, z + 13, 2.2, 1, 3, thread);
        for (const side of [-1, 1]) part('drum', dx + side * 8, 0, z + 13.4, 3.4, 1.2, 3.4, button);
      }
      return;
    }
    if(kind==='hay_bale') {
      part('block', 0, 0, 11, 72, 22, 36, '#b18b3f');
      part('block', 0, 0, 23, 69, 4, 34, '#d5ae58');
      for (const dx of [-16, 16]) {
        part('block', dx, 0, 25, 2.4, 2, 36, '#74603a');
        for (const side of [-1, 1]) part('block', dx, side * 18, 12, 2.4, 24, 1.5, '#74603a');
      }
      for (let straw = 0; straw < 6; straw++)
        part('block', (straw % 3 - 1) * 21, (straw < 3 ? -.6 : .5) * 18, 25.2, 12, .7, 1.2, '#ecce7d');
      return;
    }
    if (kind === 'wood_table' || kind === 'wood_bench' || kind === 'metal_workbench') {
      const metal = kind === 'metal_workbench';
      contactShadow(57, 35);
      block(0, 0, 17, 52, 7, 31, metal ? '#697274' : '#8f7049');
      for (const side of [-1, 1]) for (const along of [-1, 1]) block(side * 21, along * 11, 7, 4, 15, 4, '#514330');
      if (metal) {
        block(6, 0, 20.7, 1.3, .65, 28, '#465259');
        block(-9, -5, 21.4, 15, 1.8, 3.1, '#bdc8c8', rot - .37);
        block(0, 15.7, 18.9, 49, 1.4, .8, '#aeb9ba');
      } else {
        block(0, -5, 20.7, 44, .7, 1.3, '#bd9567');
        block(2, 4, 20.7, 39, .6, 1.5, '#665038');
        block(0, 15.7, 18.9, 49, 1.35, .8, '#bea278');
      }
      return;
    }
    if (kind === 'wood_chair' || kind === 'bar_stool') {
      const chair = kind === 'wood_chair';
      contactShadow(40, 34);
      this.stamp('crown', x, y, 13, 42 * scale, 23 * scale, 32 * scale, chair ? '#95754b' : '#805f40', rot);
      if (chair) {
        part('block', 0, -10, 26, 30, 12, 3, '#9e7a51');
        part('block', 0, 4, 23, 26, 1, 1.1, '#c39a66');
        part('block', 0, 11, 21, 26, 1, 1.1, '#6b5137');
      } else {
        part('crown', 0, 0, 23, 30, 4, 26, '#aa6851');
        part('block', 0, 6, 25.15, 22, .8, 1.25, '#ca8c6b');
        part('block', 0, 10, 11, 26, 2, 2.5, '#475057');
      }
      return;
    }
    if(kind==='duck_throne') { block(0,0,12,45,15,35,'#633b83');block(0,-17,30,47,40,10,'#7d4aa5');block(0,-23,54,35,9,6,'#edcc57');return; }
    if(kind==='ice_beacon') { this.stamp('drum',x,y,17,21*scale,37*scale,21*scale,'#7fc8dc',rot);this.stamp('crown',x,y,42*scale,16*scale,33*scale,16*scale,'#d7ffff',rot);return; }
    if (kind === 'vending_machine') {
      this.vendingMachine(x, y, 37 * scale, 30 * scale, 37 * scale, rot, this.actorAlpha, false);
      return;
    }
    if(['billboard','bedside_cabinet','bed','table_field_kit','table_map_cup'].includes(kind)) {
      const color=kind==='billboard'?'#855d3c':kind==='bed'?'#777c83':'#8b714d';
      block(0,0,15,kind==='bed'?56:37,kind==='bed'?9:29,kind==='bed'?78:30,color);
      if (kind === 'bed') {
        contactShadow(61, 82);
        block(0, -24, 22, 53, 9, 24, '#ddd6c5');
        block(0, 15, 21, 52, 3, 42, '#838f77');
        block(0, 6, 22.7, 50, .7, 2, '#adb59b');
        block(0, 31, 22.7, 50, .7, 1.35, '#596650');
      } else if (kind === 'bedside_cabinet') {
        contactShadow(42, 34);
        block(0, 15.3, 20, 32, .9, 1, '#5c4734');
        block(0, 16.1, 23.5, 10, 2.4, 2, '#c4a677');
        block(0, -3, 30, 32, 1.1, 2, '#b68f63');
      }
      else if(kind==='billboard')block(0,-8,35,32,17,3,'#d6bb77');
      else for(const side of [-1,1])block(side*12,0,5,3,11,3,'#504a3b');
      return;
    }
    if(kind==='crane'||kind==='bollard') {
      this.stamp('drum',x,y,28,kind==='crane'?20:9,54,kind==='crane'?20:9,'#bd9d54',rot);
      if(kind==='crane'){block(24,-9,47,66,8,8,'#c2a45a');block(51,-7,23,3,34,3,'#4a4b45');}
      return;
    }
    if (kind === 'palace_topiary') {
      part('drum', 0, 0, 3, 29, 6, 29, '#736b58');
      part('drum', 0, 0, 6.5, 26, 3, 26, '#a3977c');
      part('crown', 0, 0, 15, 28, 18, 27, '#344a3a');
      part('crown', 0, 0, 24, 23, 16, 23, '#53694c');
      part('crown', -3, -3, 30, 13, 11, 13, '#7c8864');
      return;
    }
    if (kind === 'berry_bush') {
      for (const [dx, dy, z, color] of [[-10,-5,12,'#41663d'], [10,-6,13,'#597940'],
        [-9,7,13,'#527a41'], [10,7,14,'#6c8b48'], [0,1,20,'#79994e']] as const) {
        part('crown', dx, dy, z, 22, 20, 21, color);
      }
      for (const [dx, dy, z] of [[-12,8,21], [-7,11,20], [2,3,29], [8,6,25], [13,8,22], [9,-9,21]]) {
        part('round', dx, dy, z, 5.5, 5.5, 5.5, '#bf5345');
      }
      return;
    }
    if(['thorn_bush','potted_flower'].includes(kind)) {
      for(let i=0;i<5;i++)this.stamp('crown',x+Math.cos(i*1.257)*14*scale,y+Math.sin(i*1.257)*11*scale,13+i%2*5,18*scale,17*scale,17*scale,kind==='thorn_bush'?'#46543b':kind==='potted_flower'?'#627f49':'#64854b',i);
      if (kind === 'potted_flower') {
        contactShadow(36, 29);
        part('drum', 0, 0, 5, 22, 9, 22, '#93644a');
        part('crown', 0, 2, 24, 10, 4, 9, '#dcb86a');
      }
      return;
    }
    const palettes:Record<string,string>={stone_steps:'#817f76',wood_steps:'#98764c',duck_king_statue:'#b19c65',king_vault_gate:'#867352',lava_pool:'#e26e3d',lava_fissure:'#ed6f3c',ice_beacon:'#71b7d1'};
    const color=palettes[kind]??'#8e7955';
    this.stamp('crown',x,y,13,42*scale,23*scale,32*scale,color,rot);
  }

  private royalFlag(x: number, y: number, base: number, angle: number, scale: number, opacity: number) {
    const purple = '#683482', gold = '#e6bb59';
    const cloth = (shape: Shape, dx: number, dy: number, height: number, w: number, h: number,
      d: number, color: string, yaw = 0) => this.stamp(shape,
      x + scale * (dx * Math.cos(angle) - dy * Math.sin(angle)),
      y + scale * (dx * Math.sin(angle) + dy * Math.cos(angle)),
      base + height * scale, w * scale, h * scale, d * scale, color, angle + yaw, opacity);
    cloth('drum', 0, 0, 42, 3.5, 84, 3.5, '#685442');
    cloth('round', 0, 0, 85, 7, 7, 7, gold);
    const wave = (distance: number) => Math.sin(this.animT * 4 - distance * .18 + x * .018) * distance * .085;
    for (let i = 0; i < 7; i++) {
      const dx = 3 + i * 5;
      const dy = wave(dx);
      const slope = Math.atan2(wave(dx + 2.5) - wave(dx - 2.5), 5);
      const height = i >= 5 ? 22 - (i - 4) * 2.5 : 22;
      cloth('block', dx, dy, 67, 5.7, height, 1.25, purple, slope);
      for (const side of [-1, 1]) cloth('block', dx, dy, 67 + side * height / 2, 5.7, 1.8, 1.55, gold, slope);
    }
    for (const face of [-1, 1]) {
      const dy = wave(16) + face;
      cloth('round', 15, dy, 65, 12, 6, 1.1, gold);
      cloth('round', 19, dy, 70, 5.5, 6, 1.1, gold);
      cloth('block', 22, dy, 69, 3.5, 1.6, 1.1, '#f4a548');
      for (const dx of [17.8, 19.3, 20.8]) cloth('crown', dx, dy, 74, 1.8, 3, 1.2, gold);
    }
  }

  private castleRoof(floor: Floor, g: Game, x: number, y: number, inside: boolean) {
    if (inside) return;
    const width = floor.w + 36, depth = floor.h + 36;
    const purple = '#633779', shadow = '#412651', gold = '#d9ad54';
    const opacity = this.behindPlayer(g, x, y, width + 35, depth + 35, 176) ? .25 : 1;
    const part = (shape: Shape, dx: number, dy: number, z: number, w: number, h: number, d: number,
      color: string, angle = 0) => this.stamp(shape, x + dx, y + dy, z, w, h, d, color, angle, opacity);

    part('block', 0, 0, 77, width + 12, 20, depth + 12, shadow);
    part('block', 0, 0, 88, width + 20, 5, depth + 20, gold);
    part('block', 0, 0, 93, width - 9, 6, depth - 9, purple);
    for (const side of [-1, 1]) {
      for (let dx = -width / 2 + 54; dx < width / 2 - 39; dx += 42) {
        part('block', dx, side * depth / 2, 98, 22, 16, 14, purple);
        part('block', dx, side * depth / 2, 107, 24, 3, 15, gold);
      }
      for (let dy = -depth / 2 + 53; dy < depth / 2 - 37; dy += 42) {
        part('block', side * width / 2, dy, 98, 14, 16, 22, purple);
        part('block', side * width / 2, dy, 107, 15, 3, 24, gold);
      }
      for (const end of [-1, 1]) {
        const dx = side * (width / 2 - 29), dy = end * (depth / 2 - 29);
        part('drum', dx, dy, 97, 75, 78, 75, shadow);
        part('drum', dx, dy, 130, 80, 9, 80, gold);
        part('pine', dx, dy, 159, 81, 56, 81, purple);
        part('crown', dx, dy, 190, 11, 13, 11, '#f2cc6c');
      }
    }
    part('block', 0, 0, 120, 265, 52, 170, shadow);
    part('block', 0, 0, 148, 274, 6, 180, gold);
    part('roofLeft', 0, 0, 177, 274, 55, 180, '#7e4c96');
    part('roofRight', 0, 0, 177, 274, 55, 180, purple);
    part('gable', 0, 0, 177, 274, 55, 180, purple);
    part('block', 0, 0, 205, 7, 6, 180, gold);
    this.royalFlag(x, y - 10, 207, .06, 1.35, opacity);
    // Heraldic hangings flank the entrance and leave the door gap clear.
    for (const side of [-1, 1]) {
      const dx = side * 103, dy = depth / 2 + 3;
      part('block', dx, dy, 63, 41, 5, 5, gold);
      part('block', dx, dy, 45, 35, 31, 3, purple);
      part('block', dx, dy, 29, 35, 3, 3, gold);
      part('round', dx - 3, dy + 2, 43, 19, 9, 2, gold);
      part('round', dx + 4, dy + 2, 49, 8, 8, 2, gold);
      part('block', dx + 10, dy + 2, 48, 5, 2, 2, '#ed9e46');
      for (const tip of [-1, 0, 1]) part('crown', dx + 4 + tip * 2.6, dy + 2, 54, 3, 5, 2, gold);
    }
  }

  private roofRadar(x: number, y: number, roofHeight: number, opacity: number) {
    const angle = this.animT * 1.26;
    this.stamp('block', x, y, roofHeight + 3, 51, 12, 44, '#343f42', 0, opacity);
    this.stamp('drum', x, y, roofHeight + 12, 31, 13, 31, '#879da0', 0, opacity);
    this.stamp('drum', x, y, roofHeight + 23, 12, 19, 12, '#435a61', angle, opacity);
    const part = (dx: number, dy: number, height: number, w: number, h: number, d: number, color: string, pitch = 0) => {
      const c = Math.cos(angle), s = Math.sin(angle);
      this.stamp('block', x + dx * c - dy * s, y + dx * s + dy * c, roofHeight + height,
        w, h, d, color, angle, opacity, pitch);
    };
    // The reflector, cross braces and feed horn rotate together on the pedestal.
    for (let i = -3; i <= 3; i++) {
      const edge = Math.abs(i) === 3;
      part(i * 11, i * i * .9, 48, 3, edge ? 27 : 36, 4, '#b9d0c8', -.24);
    }
    for (const row of [-1, 0, 1]) {
      const height = 48 + row * 12;
      part(0, -row * 3, height, 68, row === 0 ? 3 : 4, 3, row === 0 ? '#6f9fa7' : '#e0ebdf');
    }
    part(0, 13, 48, 4, 5, 30, '#65777a');
    part(0, 25, 48, 10, 10, 8, '#90d2ce');
    const blink = (.28 + .65 * Math.max(0, Math.cos(this.animT * 4))) * opacity;
    this.stampGlow('round', x - 19, y + 13, roofHeight + 11, 6, 6, 6, '#f85d43', 0, blink);
  }

  private house(floor:Floor,g:Game) {
    if(!floor.roofed)return;
    const x = floor.x + floor.w / 2, y = floor.y + floor.h / 2;
    const p = g.player, art = PLUSH_ART[g.mapId] ?? PLUSH_ART.island;
    const inside = g.mode !== 'demo' && p.x >= floor.x && p.x <= floor.x + floor.w
      && p.y >= floor.y && p.y <= floor.y + floor.h;
    if (g.mapId === 'mausoleum' && floor.name === '王座大厅') {
      this.castleRoof(floor, g, x, y, inside);
      return;
    }
    const overhang = g.mapId === 'mausoleum' ? 54 : 40;
    const roofWidth = floor.w + overhang, roofDepth = floor.h + overhang, eaves = 51;
    const span = roofWidth / 2, rise = Math.max(25, Math.min(115, roofWidth * art.rise));
    const ridgeHeight = eaves + rise;
    const isHangar = g.mapId === 'airbase' && floor.name.endsWith('机库');
    if (!inside) {
      // 整栋房子作为一块厚绒布压在草毡上，脚下留一圈柔和的接触阴影。
      this.softShadow(x, y, roofWidth, roofDepth, .38);
      const dx = Math.abs(p.x - x);
      const crossSection = Math.max(0, 1 - dx / span);
      const roofHeightAtPlayer = eaves + rise * (isHangar ? Math.sin(crossSection * Math.PI / 2) : crossSection);
      const coversPlayer = g.mode !== 'demo' && dx < span + p.r
        && p.y < y + roofDepth / 2 - roofHeightAtPlayer + p.r * 2
        && p.y > y - roofDepth / 2 - roofHeightAtPlayer - p.r;
      const opacity = coversPlayer ? .25 : 1;
      if (isHangar) {
        this.stamp('hangarRoof', x, y, eaves + rise / 2, roofWidth, rise, roofDepth, art.roof, 0, opacity);
        const ribs = 6;
        for (let i = 0; i <= ribs; i++) {
          const offset = (i / ribs - .5) * roofDepth * .95;
          this.stamp('hangarRoof', x, y + offset, eaves + rise / 2 + 1.5, roofWidth + 2, rise,
            5, art.ridge, 0, opacity);
        }
      } else {
      this.stamp('roofLeft',x,y,eaves+rise/2,roofWidth,rise,roofDepth,art.rib,0,opacity);
      this.stamp('roofRight',x,y,eaves+rise/2,roofWidth,rise,roofDepth,art.rib,0,opacity);
      const slopeAngle = Math.atan2(rise, span);
      const slopeLength = Math.hypot(span, rise);
      // 灯芯绒屋顶：一根根圆滚滚的绒条顺着坡面从屋脊铺到屋檐。
      // 每根都是独立的圆角盒，条与条之间自然形成暗沟——参考图里那片红屋顶就是这么“缝”出来的。
      const ribs = Math.max(5, Math.round(roofDepth / 26));
      const ribWidth = roofDepth / ribs;
      const thread = '#f7e6c4';
      // 顺坡面的一排手工针脚：压在每两块绒布的交界上。
      const slopeStitch = (px: number, py: number, pz: number, roll: number) => {
        for (let o = -slopeLength * .43; o <= slopeLength * .43; o += 11) {
          this.stamp('plushBlock', px + o * Math.cos(roll), py, pz + o * Math.sin(roll),
            3.6, 1.7, 2.5, thread, 0, opacity, 0, roll);
        }
      };
      // 沿屋脊/檐口方向的一排针脚。
      const alongStitch = (px: number, py: number, pz: number) => {
        for (let yy = -roofDepth * .46; yy <= roofDepth * .46; yy += 9) {
          this.stamp('plushBlock', px, py + yy, pz, 2.4, 1.7, 4.2, thread, 0, opacity);
        }
      };
      for (const side of [-1, 1]) {
        const roll = side < 0 ? slopeAngle : -slopeAngle;
        const cx = x + side * span * .5;
        const cz = eaves + rise * .5 + 4.4;
        for (let i = 0; i < ribs; i++) {
          const dy = ((i + .5) / ribs - .5) * roofDepth * .99;
          // 每三根换一档深浅；绒条加粗，条间只留一道窄沟。
          const tone = i % 3 === 1 ? art.rib : art.roof;
          this.stamp('plushPanel', cx, y + dy, cz,
            slopeLength * 1.02, 12.5, ribWidth * .97, tone, 0, opacity, 0, roll);
          if (i > 0) slopeStitch(cx, y + (i / ribs - .5) * roofDepth * .99, cz + 7.4, roll);
        }
        // 加粗的浅橙檐口包边 + 檐口针脚 + 奶油色山墙。
        this.stamp('plushBlock', x + side * span, y, eaves + 1, 13, 13, roofDepth + 7, art.ridge, 0, opacity);
        alongStitch(x + side * span, y, eaves + 9.5);
        this.stamp('gable', x, y + side * (roofDepth / 2 - 3), eaves + rise / 2, roofWidth - 9, rise, 2, art.wall, 0, opacity);
        if (g.mapId === 'mausoleum') this.stamp('crown', x, y + side * roofDepth / 2, ridgeHeight + 6, 18, 22, 17, art.trim, 0, opacity);
        // 山墙斜边也压一圈缝线，和檐口的缝在转角处汇合。
        slopeStitch(cx, y + side * (roofDepth / 2 + 2), cz + 7.4, roll);
      }
      // 屋脊：更粗的浅橙绒条，两侧各一排针脚。
      this.stamp('plushBlock', x, y, ridgeHeight + 4.6, 18, 15, roofDepth + 11, art.ridge, 0, opacity);
      alongStitch(x - 9, y, ridgeHeight + 13.5);
      alongStitch(x + 9, y, ridgeHeight + 13.5);
      // 四个转角：圆钝的布角盖收口。针脚在盖前停住，不在角上交叉。
      for (const end of [-1, 1]) {
        const cy = y + end * (roofDepth / 2 + 2);
        this.stamp('plushRound', x, cy, ridgeHeight + 5, 15, 15, 15, art.ridge, 0, opacity);
        for (const side of [-1, 1]) {
          this.stamp('plushRound', x + side * span, cy, eaves + 2, 12, 12, 12, art.ridge, 0, opacity);
        }
      }
      }
      if (g.mapId === 'airbase' && floor.name === '冰封雷达站') {
        const offset = floor.w * .26;
        this.roofRadar(x + offset, y + floor.h * .23, eaves + rise * (1 - offset / span), opacity);
      }
    }
    if (g.training) return;
    const wallOffset = floor.wallInset ?? (g.mapId === 'island' ? 0 : 18);
    const opacity = this.behindPlayer(g, x, y, floor.w + wallOffset * 2, floor.h + wallOffset * 2, 48) ? .25 : 1;
    const doors = exteriorDoors(floor);
    // 正交相机固定从正南 45° 俯视：北墙被屋脊挡住、东西墙在屏幕上只剩一条线。
    // 过去四面都开窗，实际只有南面看得见，另外三面只是给墙根添了几道竖线；
    // 现在只朝镜头这一面开窗，并把整扇窗压在屋檐遮挡线以下（南墙 z≈26 以下），保证完整露出来。
    const face = y + floor.h / 2 + wallOffset;
    // 一栋楼只用一种窗色：以前按窗格随机亮灯，同一面墙上冷蓝和暖黄挨着，像补丁。
    const litWindows = Math.abs(Math.round(floor.x / 7) * 31 + Math.round(floor.y / 13) * 17 + Math.round(floor.w)) % 3 === 0;
    const glassTop = litWindows ? '#e9c887' : '#9dbfc6';
    const glassBottom = litWindows ? '#a8732f' : '#527782';
    const addWindow = (wx: number) => {
      const windowWidth = 32;
      if (doors.some(({ door, side: doorSide, face: doorFace }) => doorSide === 1 &&
        door.horizontal && Math.abs(doorFace - face) < 1 &&
        Math.abs(wx - door.x) < door.width / 2 + windowWidth / 2 + 8)) return;
      const wall = g.map.solids.find(s => {
        if (s.dead || s.t !== 0 || !['wall', 'castle_wall', 'rack'].includes(s.kind)) return false;
        return Math.abs(s.y + s.h - face) < .1
          && wx - windowWidth / 2 >= s.x && wx + windowWidth / 2 <= s.x + s.w;
      });
      if (!wall) return;
      const wallTop = wall.kind === 'rack' ? 25 : 48;
      // 墙面只有 48 高，窗做成「窗楣 + 玻璃 + 窗台」三层：上下各留一圈墙，窗才不像被挤扁。
      const height = Math.min(26, wallTop - 18);
      const center = 14 + height / 2;
      const plate = (w: number, h: number, z: number, off: number, thick: number, color: string, layer: number, dx = 0) =>
        this.stamp('block', wx + dx, face + off, z, w, h, thick, color, 0, opacity, 0, 0, undefined, layer);
      // 深色窗套 → 上亮下暗的玻璃 → 米白窗棂 → 窗台与台下投影。不做窗楣：它会把矮墙上的窗压扁。
      plate(windowWidth + 8, height + 8, center, .7, 1.4, '#7a5a44', 2);
      plate(windowWidth, height * .52, center + height * .22, 1.7, 1.2, glassTop, 3);
      plate(windowWidth, height * .48, center - height * .24, 1.7, 1.2, glassBottom, 3);
      plate(2, height, center, 2.2, 1, '#f8f1e2', 4);
      plate(windowWidth, 2, center + 1, 2.2, 1, '#f8f1e2', 4);
      plate(windowWidth + 11, 2.6, center - height / 2 - 2.6, 1.5, 2.6, '#f2e8d2', 4);
      plate(windowWidth + 15, 1.2, center - height / 2 - 4.6, 1.2, .9, '#9a8468', 3);
    };
    // 南墙被门洞切成若干段，每段按宽度排 1~2 扇窗，天然避开门口。
    const southWalls = g.map.solids.filter(s => !s.dead && s.t === 0
      && ['wall', 'castle_wall', 'rack'].includes(s.kind) && Math.abs(s.y + s.h - face) < .1);
    for (const segment of southWalls) {
      const usable = segment.w - 20;
      if (usable < 52) continue;
      const count = usable >= 230 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        addWindow(segment.x + 10 + usable * ((i + .5) / count));
      }
    }
    if (g.mapId === 'island' && floor.name === '车站') this.trainStation(floor, g, ridgeHeight);
  }

  /** 鸭岛车站：站台、雨棚、长椅、站牌和楼前时钟，让火车站有明确的车站轮廓。 */
  private trainStation(floor: Floor, g: Game, roofTop: number) {
    const cx = floor.x + floor.w / 2;
    const south = floor.y + floor.h;
    const alpha = this.behindPlayer(g, cx, south + 30, floor.w + 60, 86, 88) ? .28 : 1;
    // Rooftop clock tower and station name board give the building a railway silhouette.
    const towerX = cx, towerY = floor.y + floor.h * .42;
    this.stamp('block', towerX, towerY, roofTop + 9, 28, 18, 28, '#3d514c', 0, alpha);
    this.stamp('block', towerX, towerY, roofTop + 21, 22, 10, 22, '#c7b67b', 0, alpha);
    this.stamp('drum', towerX, towerY, roofTop + 28, 20, 4, 20, '#2f3a3a', 0, alpha);
    this.stamp('drum', towerX, towerY, roofTop + 30, 16, 3, 16, '#f2e7c6', 0, alpha);
    this.stamp('block', towerX, towerY - 3, roofTop + 31.5, 2.5, 2, 7, '#313a38', 0, alpha);
    this.stamp('block', towerX + 3.5, towerY + 1, roofTop + 31.5, 7, 2, 2.5, '#313a38', 0, alpha);
    this.stamp('block', towerX, towerY + 13, roofTop + 15, 38, 8, 3, '#245a66', 0, alpha);
    this.stamp('block', towerX, towerY + 14, roofTop + 16, 28, 2.5, 3.5, '#f0d89a', 0, alpha);
    // Concrete platform and yellow safety line before the rails.
    this.stamp('block', cx, south + 28, 3, floor.w + 48, 6, 50, '#a49a80', 0, alpha);
    this.stamp('block', cx, south + 49, 6.6, floor.w + 42, 1.5, 3.5, '#e6c46d', 0, alpha);
    // Canopy posts and roof.
    for (const dx of [-.38, 0, .38]) for (const dy of [13, 41]) {
      this.stamp('block', cx + dx * floor.w, south + dy, 40, 7, 76, 7, '#4e5c55', 0, alpha);
      this.stamp('block', cx + dx * floor.w, south + dy, 78, 10, 4, 10, '#c2b080', 0, alpha);
    }
    this.stamp('block', cx, south + 27, 82, floor.w + 54, 7, 54, '#3f5b57', 0, alpha);
    this.stamp('block', cx, south + 27, 86, floor.w + 46, 2, 46, '#d9c589', 0, alpha);
    this.stamp('block', cx, south + 54, 80, floor.w + 44, 12, 3, '#245a66', 0, alpha);
    this.stamp('block', cx, south + 55, 81, floor.w * .34, 4, 4, '#f0d89a', 0, alpha);
    // Benches under the canopy.
    for (const dx of [-.28, .28]) {
      const bx = cx + dx * floor.w;
      this.stamp('block', bx, south + 24, 20, 46, 5, 16, '#9b7047', 0, alpha);
      this.stamp('block', bx, south + 29, 26, 46, 13, 3, '#b18455', 0, alpha);
      for (const side of [-1, 1]) this.stamp('block', bx + side * 18, south + 24, 10, 4, 20, 4, '#5c5142', 0, alpha);
    }
    // Platform lamps and a station clock on a post.
    for (const dx of [-.46, .46]) {
      const lx = cx + dx * floor.w;
      this.stamp('block', lx, south + 38, 58, 4, 116, 4, '#4b4f49', 0, alpha);
      this.stampGlow('round', lx, south + 38, 118, 14, 14, 14, '#ffe4a4', 0, alpha * .75);
    }
    // 站钟：表盘竖直朝向站台（原来用 drum 平躺，表盘朝天，俯视像块饼，读不出是钟）。
    // 钟立在雨棚外沿、背对空地，表盘竖直朝站台，剪影不被棚顶和墙面吃掉。
    const clockX = cx - floor.w * .64, clockY = south + 34;
    this.stamp('block', clockX, clockY, 72, 7, 144, 7, '#3b4340', 0, alpha);
    this.stamp('block', clockX, clockY + 6, 141, 7, 7, 18, '#333b38', 0, alpha);            // 悬臂
    this.stamp('drum', clockX, clockY + 11, 144, 34, 5, 34, '#1d2524', 0, alpha, Math.PI / 2);   // 外圈
    for (const facing of [1, -1]) {   // 两面都做，免得背光那面发黑
      const fy = clockY + 11 + facing * 4.6;
      this.stamp('drum', clockX, fy, 144, 28, 2, 28, '#f7f0da', 0, alpha, Math.PI / 2);
      this.stamp('block', clockX, fy + facing * 1.6, 145.8, 2.4, 10.5, 1.2, '#2b3238', 0, alpha);
      this.stamp('block', clockX + 4.8, fy + facing * 1.6, 143.7, 9.6, 2.4, 1.2, '#2b3238', 0, alpha);
      this.stamp('drum', clockX, fy + facing * 1.7, 144, 3.4, 1, 3.4, '#8c7a52', 0, alpha, Math.PI / 2);
    }
    this.stamp('drum', clockX, clockY + 11, 162, 5, 2, 5, '#c8b27a', 0, alpha, Math.PI / 2);     // 钟顶饰
    // A couple of luggage carts at the platform ends.
    for (const side of [-1, 1]) {
      const lx = cx + side * (floor.w * .42);
      this.stamp('block', lx, south + 12, 13, 30, 5, 18, '#6f6b5b', 0, alpha);
      this.stamp('block', lx, south + 12, 18, 24, 6, 14, '#8d7954', 0, alpha);
      for (const wx of [-9, 9]) this.stamp('drum', lx + wx, south + 12, 5, 8, 4, 8, '#343635', 0, alpha, Math.PI / 2);
    }
  }

  private corpseDuck(c:Game['containers'][number],alpha:number) {
    const r=Math.max(12,c.w/2),ca=Math.cos(c.angle),sa=Math.sin(c.angle);
    const [body,wing]=FEATHER_COLORS[c.etype??'chicken'];
    const point=(dx:number,dy:number)=>({x:c.x+dx*ca-dy*sa,y:c.y+dx*sa+dy*ca});
    const part=(shape:Shape,dx:number,dy:number,z:number,w:number,h:number,d:number,color:string,angle=c.angle)=>{
      const p=point(dx,dy); this.stamp(shape,p.x,p.y,z,w,h,d,color,angle,alpha);
    };
    this.stamp('round',c.x+2,c.y-2,.35,r*2.25,.5,r*1.52,'#454b3d',0,.24);
    part('round',-.12*r,0,3.2,r*2.02,4.6,r*1.4,body);
    part('round',-.12*r,-.47*r,4.2,r*1.25,3.2,r*.55,wing);
    part('round',-.12*r,.47*r,4.2,r*1.25,3.2,r*.55,wing);
    part('round',.69*r,0,5.1,r*.93,4.8,r*.9,body);
    part('crown',1.16*r,0,4.5,r*.44,3.3,r*.4,'#ec9639');
    for(const side of [-1,1]) {
      part('round',-1.05*r,side*.27*r,3.2,r*.42,2.2,r*.23,'#d88535');
      const eye=point(.69*r,side*.23*r),eyeSize=Math.max(4.5,r*.23);
      // 死鸭的 X 眼直接画在头上，不垫白色眼底
      this.stamp('block',eye.x,eye.y,9,eyeSize,1.7,1.6,'#302a26',c.angle+Math.PI/4,alpha);
      this.stamp('block',eye.x,eye.y,9,eyeSize,1.7,1.6,'#302a26',c.angle-Math.PI/4,alpha);
    }
    for(const side of [-1,1])part('round',-1.02*r,side*.25*r,5.2,r*.4,2,r*.28,wing);
    if (c.etype === 'hen') {
      // A few shared-palette feathers and a low comb keep the fallen thrower distinct.
      for (let i = -2; i <= 2; i++) {
        const fan = i / 2;
        part('crown', -1.3 * r - Math.abs(fan) * r * .04, fan * r * .39, 3.6,
          r * .54, 2.2, r * .25, i % 2 === 0 ? FEATHER_COLORS.hen[2] : body, c.angle + fan * .22);
      }
      part('round', .70 * r, 0, 8.0, r * .38, 1.6, r * .32, FEATHER_COLORS.hen[2]);
    }
  }

  /** 把颜色向目标色混合（受击闪白用），混合比例量化为 8 档并缓存，避免每帧产生新字符串。 */
  private tintToward(color:string,target:string,t:number) {
    const step=Math.round(Math.min(1,Math.max(0,t))*8);
    if(step<=0)return color;
    const key=`${color}|${target}|${step}`;
    let out=this.tintCache.get(key);
    if(!out) {
      const css=color.replace(/^rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)$/,'rgb($1,$2,$3)');
      out='#'+new THREE.Color().setStyle(css,THREE.SRGBColorSpace).lerp(new THREE.Color().setStyle(target,THREE.SRGBColorSpace),step/8).getHexString(THREE.SRGBColorSpace);
      this.tintCache.set(key,out);
    }
    return out;
  }

  /**
   * 鸭形角色（玩家、杂兵、BOSS 共用）。
   * motion 只读取游戏已有的状态（速度、后坐、受击、翻滚），所有姿态变化都只发生在渲染端，
   * 不影响碰撞、命中与 AI。
   */
  // ---------------- M3：地面贴花 ----------------
  private initDecals() {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (const kind of Object.keys(DECAL_URLS) as DecalKind[]) {
      const capacity = 96;
      const texture = new THREE.Texture();
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      const material = new THREE.ShaderMaterial({
        uniforms: { map: { value: texture } },
        vertexShader: `attribute float aAlpha; attribute vec3 aTint; varying vec2 vUv; varying float vAlpha; varying vec3 vTint;
          void main() { vUv = uv; vAlpha = aAlpha; vTint = aTint; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vAlpha; varying vec3 vTint;
          void main() { vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb * vTint, c.a * vAlpha);
          #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false,
      });
      const mesh = new THREE.InstancedMesh(geo, material, capacity);
      const alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      alpha.setUsage(THREE.DynamicDrawUsage); tint.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aAlpha', alpha); geo.setAttribute('aTint', tint);
      const entry = { mesh, alpha, tint, used: 0, ready: false };
      // 每种贴花各一份几何体：实例属性挂在几何体上，不能共用。
      mesh.geometry = geo.clone();
      mesh.geometry.setAttribute('aAlpha', alpha); mesh.geometry.setAttribute('aTint', tint);
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      mesh.count = 0;
      this.scene.add(mesh);
      this.decalMeshes.set(kind, entry);
      // 用 Image 而不是 TextureLoader：小游戏适配层只补了全局 Image。
      const image = new Image();
      image.onload = () => { texture.image = image; texture.needsUpdate = true; entry.ready = true; };
      image.src = DECAL_URLS[kind];
    }
    geo.dispose();
  }

  private beginDecals() {
    for (const d of this.decalMeshes.values()) d.used = 0;
    const dt = this.frameDt;
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.t += dt;
      if (d.t >= d.life) { this.decals.splice(i, 1); continue; }
      const fade = Math.min(1, d.t / .1) * Math.min(1, (d.life - d.t) / .7);
      this.decal(d.kind, d.x, d.y, d.size * (1 + .06 * Math.min(1, d.t / .25)), d.rot, d.alpha * fade, d.tint);
    }
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.t += dt;
      if (sh.t >= 1.6) { this.shards.splice(i, 1); continue; }
      if (sh.z > 1) {
        sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.z += sh.vz * dt; sh.vz -= 900 * dt;
        if (sh.z <= 1) { sh.z = 1; sh.vx *= .25; sh.vy *= .25; }
      }
      const fade = Math.min(1, (1.6 - sh.t) / .5);
      this.stamp('block', sh.x, sh.y, sh.z + sh.size * .3, sh.size, sh.size * .45, sh.size * .7, sh.color, sh.spin * sh.t * (sh.z > 1 ? 1 : 0) + sh.spin, fade);
    }
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const fx = this.impacts[i];
      fx.t += dt;
      if (fx.t >= .45) { this.impacts.splice(i, 1); continue; }
      const k = fx.t / .45;
      // 落地冲击：一圈快速外扩的尘土环 + 中心闪光，0.45 秒内消失。
      this.stampGlow('ring', fx.x, fx.y, 3, fx.r * 2 * (.35 + .75 * k), 8, fx.r * 2 * (.35 + .75 * k), fx.color, 0, (1 - k) * .85);
      this.stamp('ring', fx.x, fx.y, 2, fx.r * 2 * (.25 + .6 * k), 10, fx.r * 2 * (.25 + .6 * k), '#d8c9a8', 0, (1 - k) * .5);
      if (k < .25) this.stampGlow('round', fx.x, fx.y, 3, fx.r * .9, 2, fx.r * .9, '#fff4d0', 0, (1 - k / .25) * .45);
    }
  }

  private decal(kind: DecalKind, x: number, y: number, size: number, rot: number, alpha: number, tint = '#ffffff') {
    const d = this.decalMeshes.get(kind);
    if (!d || !d.ready || alpha <= .01 || d.used >= d.alpha.count) return;
    this.transform.position.set(x, 1.1, y);
    this.transform.rotation.set(0, -rot, 0);
    this.transform.scale.set(size, 1, size);
    this.transform.updateMatrix();
    d.mesh.setMatrixAt(d.used, this.transform.matrix);
    d.alpha.setX(d.used, Math.min(1, alpha));
    this.color.set(tint);
    d.tint.setXYZ(d.used, this.color.r, this.color.g, this.color.b);
    d.used++;
  }

  private endDecals() {
    for (const d of this.decalMeshes.values()) {
      d.mesh.count = d.used;
      d.mesh.instanceMatrix.needsUpdate = true;
      d.alpha.needsUpdate = true; d.tint.needsUpdate = true;
    }
  }

  private addDecal(kind: DecalKind, x: number, y: number, size: number, life: number, tint = '#ffffff', alpha = .9) {
    if (this.decals.length > 60) this.decals.shift();
    this.decals.push({ kind, x, y, size, rot: (x * 12.9898 + y * 78.233) % TAU, t: 0, life, tint, alpha });
  }

  /** 从 e.special 的前后变化推断“招式刚刚落地”，在渲染端留下贴花和冲击，不改游戏状态。 */
  private trackBossCast(e: Enemy) {
    const prev = this.castMemory.get(e);
    const cur = e.special;
    if (prev && prev.special !== cur) {
      const theme = BOSS_THEME[e.type] ?? DEFAULT_THEME;
      const range = e.def.encounter?.phases[e.skillPhase]?.range ?? 290;
      const vr = e.r * ACTOR_VISUAL_SCALE_BOSS;
      if (prev.special === 'honkWind' && (prev.skill === 'slam' || prev.skill === 'quake')) {
        this.addDecal('crack', e.x, e.y, Math.min(320, range * 1.15), 2.4, theme.tint, .7);
        this.impacts.push({ x: e.x, y: e.y, r: Math.min(260, range * .8), t: 0, color: theme.warn });
        this.shake = Math.max(this.shake, 1);
      } else if (prev.special === 'honkWind') {
        this.shake = Math.max(this.shake, .55);
        this.impacts.push({ x: e.x, y: e.y, r: Math.min(320, range), t: 0, color: theme.warn });
      } else if (prev.special === 'charge') {
        this.addDecal('crater', e.x, e.y, vr * 4.2, 2.2, theme.tint);
        this.impacts.push({ x: e.x, y: e.y, r: vr * 2.4, t: 0, color: theme.warn });
        this.shake = Math.max(this.shake, .8);
      } else if (prev.special === 'summonWind') {
        this.addDecal('nest', e.x, e.y, vr * 4.4, 2.8, theme.tint);
      }
    }
    // H1 三段震地：同一次 honkWind 内 echo 递增，每一段落地各留一圈冲击和裂纹。
    if (prev && cur === 'honkWind' && e.castSkill === 'quake' && (e.echo ?? 0) > prev.echo) {
      const theme = BOSS_THEME[e.type] ?? DEFAULT_THEME;
      const range = (e.def.encounter?.phases[e.skillPhase]?.range ?? 290) * (QUAKE_STEPS[prev.echo] ?? 1);
      this.addDecal('crack', e.x, e.y, Math.min(320, range * 1.15), 2, theme.tint, .55);
      this.impacts.push({ x: e.x, y: e.y, r: range, t: 0, color: theme.warn });
      this.shake = Math.max(this.shake, .5 + prev.echo * .2);
    }
    this.castMemory.set(e, { special: cur, skill: e.castSkill, echo: e.echo ?? 0 });
  }

  /** M3：各招式蓄力期的地面语言。只画画面，读的是已有的 special/specialT/castSkill。 */
  private bossTelegraph(e: Enemy, signature: boolean) {
    const enc = e.def.encounter;
    const phase = enc?.phases[e.skillPhase];
    const theme = BOSS_THEME[e.type] ?? DEFAULT_THEME;
    const windup = e.special === 'chargeWind' ? phase?.windup ?? .75 : phase?.windup ?? .6;
    const progress = Math.max(0, Math.min(1, windup > 0 ? 1 - e.specialT / windup : 1));
    const vr = e.r * ACTOR_VISUAL_SCALE_BOSS;
    if (e.special === 'chargeWind') {
      // 冲锋：起跑线 + 三道向前流动的箭头，越接近出发越亮。
      const len = phase?.range ?? 390, ang = Math.atan2(e.cdy, e.cdx);
      this.stamp('block', e.x + e.cdx * len / 2, e.y + e.cdy * len / 2, 1, len, 1, vr * 2, theme.dark, ang, .32 + .2 * progress);
      this.stamp('block', e.x + e.cdx * len / 2, e.y + e.cdy * len / 2, 1.3, len, 1, 4, theme.warn, ang, .7);
      for (let k = 0; k < 3; k++) {
        const t = ((this.animT * 1.6 + k / 3) % 1);
        const cx = e.x + e.cdx * (vr * 1.4 + t * (len - vr * 1.4)), cy = e.y + e.cdy * (vr * 1.4 + t * (len - vr * 1.4));
        for (const side of [-1, 1]) {
          const a = ang + side * 2.35;
          this.stampGlow('block', cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, 2, 26, 3, 7, theme.warn, a, (.35 + .55 * progress) * (1 - t * .6));
        }
      }
      this.stamp('block', e.x + e.cdx * len, e.y + e.cdy * len, 1.4, 6, 1, vr * 2.2, theme.accent, ang, .8);
      return;
    }
    if (signature) return;
    const range = phase?.range ?? 290;
    if (e.special === 'honkWind' && e.castSkill === 'quake') {
      // H1 三段震地：三道同心台阶环，当前这一段高亮收紧，已落的段变暗，脚下三颗计数灯。
      const step = e.echo ?? 0, t = step ? Math.max(0, Math.min(1, 1 - e.specialT / .45)) : progress;
      for (let k = 0; k < QUAKE_STEPS.length; k++) {
        const rr = range * QUAKE_STEPS[k] * 2;
        const alpha = k < step ? .18 : k === step ? .6 + .3 * t : .32;
        this.stamp('ring', e.x, e.y, 1.5 + k * .1, rr, k === step ? 7 : 4, rr, k === step ? theme.warn : theme.dark, 0, alpha);
      }
      const cur = range * (QUAKE_STEPS[step] ?? 1);
      this.decal('crack', e.x, e.y, Math.min(320, cur * 1.15) * (.35 + .65 * t), e.x * .37 + step, .35 + .45 * t, theme.warn);
      this.stampGlow('ring', e.x, e.y, 2, cur * 2 * (1.3 - .3 * t), 5, cur * 2 * (1.3 - .3 * t), theme.accent, 0, .15 + .3 * t);
      for (let k = 0; k < QUAKE_STEPS.length; k++) {
        const a = -Math.PI / 2 + (k - 1) * .5;
        this.stampGlow('round', e.x + Math.cos(a) * vr * 1.9, e.y + Math.sin(a) * vr * 1.9, 3, 16, 8, 16, k <= step ? theme.accent : theme.dark, 0, k <= step ? .9 : .3);
      }
    } else if (e.special === 'honkWind' && e.castSkill === 'slam') {
      // 震地：裂纹从脚下向外蔓延，外圈收紧到落点范围。
      this.stamp('ring', e.x, e.y, 1.5, range * 2, 5, range * 2, theme.warn, 0, .55 + .3 * progress);
      this.decal('crack', e.x, e.y, Math.min(320, range * 1.15) * (.35 + .65 * progress), e.x * .37, .35 + .45 * progress, theme.warn);
      this.stampGlow('ring', e.x, e.y, 2, range * 2 * (1.25 - .25 * progress), 4, range * 2 * (1.25 - .25 * progress), theme.accent, 0, .12 + .25 * progress);
    } else if (e.special === 'honkWind') {
      // 脉冲/热浪/孢子冲击：同心波纹向外推。
      this.stamp('ring', e.x, e.y, 1.5, range * 2, 5, range * 2, theme.warn, 0, .6);
      for (let k = 0; k < 3; k++) {
        const t = (this.animT * 1.3 + k / 3) % 1;
        this.stampGlow('ring', e.x, e.y, 2, range * 2 * t, 5, range * 2 * t, theme.warn, 0, (1 - t) * (.3 + .4 * progress));
      }
    } else if (e.special === 'summonWind') {
      // 召唤：脚下蛋巢逐渐成形，外圈绿光。
      const radius = Math.min(260, range * .42);
      this.stamp('ring', e.x, e.y, 1.5, radius * 2, 5, radius * 2, '#a8ed82', 0, .7);
      this.decal('nest', e.x, e.y, vr * 4.4 * (.4 + .6 * progress), e.x * .21, .5 + .45 * progress, theme.tint);
    }
  }

  /** H1：六个专属新招在蓄力期叠加的“一眼可辨”标识。只读 castSkill/lines/marks/specialT。 */
  private newMoveTelegraph(e: Enemy, progress: number) {
    const skill = e.castSkill, theme = BOSS_THEME[e.type] ?? DEFAULT_THEME, t = this.animT;
    if (skill === 'slagRain') {
      // 熔渣雨：三条平行带上空悬着熔渣滴，随蓄力下坠变亮。
      for (const line of e.lines) for (let k = 0; k < 6; k++) {
        const c = (k + .5) / 6, drop = (t * 1.4 + k * .37) % 1;
        const x = line.x0 + (line.x1 - line.x0) * c, y = line.y0 + (line.y1 - line.y0) * c;
        const z = 30 + (1 - drop) * (160 - 120 * progress);
        this.stamp('round', x, y, z, 16, 22, 16, '#ff9a3a', 0, .85);
        this.stampGlow('round', x, y, z, 26, 30, 26, '#ffd27a', 0, .35 + .3 * progress);
        this.stampGlow('round', x, y, 2, 30 * (.6 + .4 * drop), 2, 30 * (.6 + .4 * drop), '#ff6a1a', 0, .2 + .3 * drop);
      }
    } else if (skill === 'sporeSplit') {
      // 孢子囊分裂：三颗孢子囊沿扇形航线外飞，飞到一半裂成两颗。
      for (const line of e.lines) {
        const c = .06 + progress * .22;
        const x = line.x0 + (line.x1 - line.x0) * c, y = line.y0 + (line.y1 - line.y0) * c;
        const ang = Math.atan2(line.y1 - line.y0, line.x1 - line.x0), split = Math.max(0, progress - .45) * 60;
        for (const side of split > 0 ? [-1, 1] : [0]) {
          const px = x + Math.cos(ang + Math.PI / 2) * side * split, py = y + Math.sin(ang + Math.PI / 2) * side * split;
          this.stamp('round', px, py, 60 + Math.sin(t * 6) * 6, 34, 30, 34, '#7f9a4a', ang, .95);
          this.stamp('round', px, py, 66, 20, 14, 20, '#c8f07a', ang, .9);
          this.stampGlow('round', px, py, 2, 46, 2, 46, '#9bd65a', 0, .3);
        }
      }
    } else if (skill === 'gunRun') {
      // 扫射突击：交叉点打一个 X 准星，BOSS 身前一条冲锋虚线指向它。
      if (e.lines.length >= 2) {
        const [a, b] = e.lines, cx = (a.x0 + a.x1 + b.x0 + b.x1) / 4, cy = (a.y0 + a.y1 + b.y0 + b.y1) / 4;
        for (const r of [0, Math.PI / 2]) this.stamp('block', cx, cy, 1.6, 90, 1, 10, theme.accent, Math.PI / 4 + r, .85);
        this.stamp('ring', cx, cy, 1.5, 120 - 30 * progress, 5, 120 - 30 * progress, theme.accent, 0, .7);
        const len = Math.hypot(cx - e.x, cy - e.y), ang = Math.atan2(cy - e.y, cx - e.x);
        for (let d = 60; d < len - 40; d += 70) {
          const x = e.x + Math.cos(ang) * d, y = e.y + Math.sin(ang) * d;
          this.stamp('block', x, y, 1.4, 38, 1, 12, theme.warn, ang, .35 + .5 * progress);
        }
      }
    } else if (skill === 'iceBox') {
      // 冰墙围合：三面墙的位置先长出冰棱，蓄力越满越高。
      for (const line of e.lines) {
        const len = Math.hypot(line.x1 - line.x0, line.y1 - line.y0), n = Math.max(4, Math.round(len / 45));
        for (let k = 0; k < n; k++) {
          const c = (k + .5) / n, h = (18 + (k % 3) * 10) * (.3 + .9 * progress);
          this.stamp('crown', line.x0 + (line.x1 - line.x0) * c, line.y0 + (line.y1 - line.y0) * c, h * .5, 22, h, 22, k % 2 ? '#bfe8f5' : '#e8f8ff', k * .9, .8);
        }
        this.stampGlow('block', (line.x0 + line.x1) / 2, (line.y0 + line.y1) / 2, 2, len, 2, line.w * 1.6, '#7fd8ef', Math.atan2(line.y1 - line.y0, line.x1 - line.x0), .2 + .2 * progress);
      }
    } else if (skill === 'anchorRing' && e.marks.length > 2) {
      // 锚雷环阵：所有锚雷之间拉一圈黄铜锚链，链环沿圈转动。
      let cx = 0, cy = 0;
      for (const m of e.marks) { cx += m.x; cy += m.y; }
      cx /= e.marks.length; cy /= e.marks.length;
      const rr = Math.hypot(e.marks[0].x - cx, e.marks[0].y - cy);
      this.stamp('ring', cx, cy, 1.4, rr * 2, 5, rr * 2, '#d7a64a', 0, .45 + .35 * progress);
      for (let k = 0; k < 24; k++) {
        const a = k * TAU / 24 + t * .8;
        this.stamp('ring', cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 6, 16, 4, 10, '#b8893a', a, .9);
      }
      this.stampGlow('ring', cx, cy, 2, rr * 2 * (1.25 - .25 * progress), 4, rr * 2 * (1.25 - .25 * progress), '#3d8fc4', 0, .15 + .25 * progress);
    }
  }

  /** 地雷触发范围：一圈危险环 + 中心小光点（原来是整片加色光斑，会把地面洗白）。 */
  private mineZone(x: number, y: number, r: number, armed: boolean, pulse: number, color: string) {
    this.stamp('ring', x, y, 1.3, r * 2, 3, r * 2, color, 0, armed ? .45 + pulse * .3 : .2);
    this.stampGlow('ring', x, y, 1.6, r * 2 * (.96 + pulse * .06), 4, r * 2 * (.96 + pulse * .06), color, 0, armed ? .2 + pulse * .2 : .08);
    this.stampGlow('round', x, y, 14, 10 + pulse * 4, 6, 10 + pulse * 4, color, 0, armed ? .5 + pulse * .3 : .2);
  }

  private mineStyle() {
    return this.mapId === 'harbor' ? 'anchor' : this.mapId === 'hatchery' ? 'egg' : 'frost';
  }

  /** 腐叶孵化场的敌方燃烧区画成孢子毒雾（判定与伤害不变，仍是 fires）。 */
  private sporeGround(f: FireZone) {
    const fade = Math.min(1, Math.max(.18, (f.t + .12) / .25), Math.max(0, (f.dur - f.t) / .8));
    if (fade <= 0) return;
    const seed = f.x * .041 + f.y * .063;
    this.decal('crater', f.x, f.y, f.r * 2.3, seed, .55 * fade, '#9fb070');
    this.stamp('groundPatch', f.x, f.y, .9, f.r * 2, 1, f.r * 2, '#2f3a1c', seed, fade * .42);
    this.stamp('ring', f.x, f.y, 1.5, f.r * 2, 2.5, f.r * 2, '#9bd65a', 0, fade * .4);
    const count = 9;
    for (let i = 0; i < count; i++) {
      const angle = seed + i * 2.39996;
      const radius = Math.sqrt((i + .5) / count) * f.r * .75;
      const phase = this.animT * (.5 + i % 3 * .12) + i * 1.73 + seed;
      const rise = phase - Math.floor(phase);
      const x = f.x + Math.cos(angle) * radius + Math.sin(phase * 2) * 4, y = f.y + Math.sin(angle) * radius;
      const size = (18 + i % 4 * 6) * (.7 + rise * .6) * (.7 + fade * .3);
      this.stamp('round', x, y, 8 + rise * 34, size, size * .75, size, i % 2 ? '#7f9a4a' : '#a9c46a', seed + i, fade * (1 - rise) * .7);
      if (i % 3 === 0) this.stampGlow('round', x, y, 6 + rise * 20, size * .45, size * .35, size * .45, '#c8f07a', 0, fade * (1 - rise) * .5);
    }
  }

  /** M2：从 e.phase 的变化推断“刚进入二阶段”，返回变身演出剩余比例（1→0）。只读游戏状态。 */
  private trackPhase(e: Enemy) {
    const mem = this.phaseMemory.get(e);
    if (!mem) { this.phaseMemory.set(e, { phase: e.phase, t: 0 }); return 0; }
    if (e.phase > mem.phase) {
      mem.phase = e.phase; mem.t = .6;
      this.shake = Math.max(this.shake, 1);
      const theme = BOSS_THEME[e.type] ?? DEFAULT_THEME;
      const outfit = BOSS_OUTFITS[e.type];
      const vr = e.r * ACTOR_VISUAL_SCALE_BOSS;
      this.impacts.push({ x: e.x, y: e.y, r: vr * 4, t: 0, color: theme.warn });
      // 护甲碎片向四周崩飞，落地后停留约 1 秒再淡出。
      for (let k = 0; k < 12; k++) {
        const a = k * TAU / 12 + Math.random() * .4, sp = 110 + Math.random() * 120;
        this.shards.push({ x: e.x, y: e.y, z: vr * (1 + Math.random()), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          vz: 180 + Math.random() * 160, t: 0, color: k % 3 ? outfit?.trim ?? theme.dark : outfit?.coat ?? theme.dark,
          size: 6 + Math.random() * 6, spin: Math.random() * 6 });
      }
    } else if (e.phase < mem.phase) mem.phase = e.phase;
    mem.t = Math.max(0, mem.t - this.frameDt);
    return mem.t / .6;
  }

  /** M2：每个 BOSS 的专属轮廓件。p2 为二阶段：部分护甲在 bird() 里被拿掉，这里的件也会相应变化。 */
  private bossSignature(
    part: (shape: Shape, dx: number, dy: number, z: number, w: number, h: number, d: number, col: string, extraAngle?: number) => void,
    glow: (dx: number, dy: number, z: number, w: number, h: number, d: number, col: string, alpha?: number) => void,
    type: Enemy['type'], p2: boolean,
  ) {
    const shine = (dx: number, dy: number, z: number, w: number, d: number) => glow(dx, dy, z, w, .05, d, '#ffffff', .3);
    const beat = .5 + .5 * Math.sin(this.animT * 5);
    if (type === 'harborBoss') {
      // 铁钩船长：左臂换成一只大铁钩（护腕 + 钩杆 + 回弯 + 钩尖），金属高光。
      part('smooth', .1, -1.04, 1.06, .5, .46, .46, '#2f3e48');
      part('drum', .34, -1.06, 1.06, .3, .22, .3, '#b99148');
      part('block', .7, -1.06, 1.06, .74, .16, .16, '#9aa6ae');
      part('block', 1.06, -.9, 1.06, .16, .16, .46, '#9aa6ae');
      part('block', .9, -.7, 1.06, .42, .16, .16, '#9aa6ae');
      part('crown', .66, -.72, 1.08, .2, .22, .2, '#d4dde2');
      shine(.72, -1.06, 1.16, .56, .08);
    } else if (type === 'foundryBoss') {
      // 炉心监工：背上熔炉开一道炉门，里面的火光随呼吸明灭；二阶段炉门大开、火更旺。
      part('block', -1.42, 0, 1.36, .1, .62, .86, '#2a1e1a');
      glow(-1.47, 0, 1.34, .06, p2 ? .56 : .4, p2 ? .78 : .6, '#ff7a2a', .5 + .35 * beat + (p2 ? .15 : 0));
      glow(-1.5, 0, 1.3, .04, .2, .36, '#ffe08a', .6);
    } else if (type === 'broodQueen') {
      // 孵巢鸭后：身后拖一串渐小的蛋囊，囊壁有筋络，里面透出绿光。
      const sway = Math.sin(this.animT * 2.2) * .08;
      const sacs: [number, number, number, number][] = [[-1.4, 0, .74, .95], [-2.02, .1 + sway, .6, .74], [-2.5, .18 + sway * 2, .48, .54]];
      for (const [dx, dy, z, size] of sacs) {
        part('smooth', dx, dy, z, size, size * .8, size * .9, '#e6d8a8');
        part('block', dx, dy, z + size * .38, size * .8, .05, .06, '#a98d5a', .5);
        glow(dx, dy, z + size * .1, size * .5, size * .4, size * .5, '#c8f07a', (p2 ? .45 : .28) + .15 * beat);
      }
    } else if (type === 'frostMarshal') {
      // 霜羽元帅：披风下摆长出一排冰晶，尖端发光；二阶段冰晶更长。
      for (let k = -2; k <= 2; k++) {
        const len = (.78 - Math.abs(k) * .12) * (p2 ? 1.3 : 1);
        part('crown', -1.2 - Math.abs(k) * .04, k * .3, 1.0 + len * .3, .32, len, .28, '#bfe8f5', k * .2);
        glow(-1.22, k * .3, 1.0 + len * .75, .14, .14, .14, '#e8fbff', .55);
      }
    } else if (type === 'ironGuard') {
      // 铁壁统领：左手一面塔盾，红色徽记 + 金属高光；二阶段盾牌上半截崩掉，露出红色裂口。
      const h = p2 ? 1.35 : 2.2;
      part('block', 1.14, -.62, .1 + h / 2, .22, h, 1.42, '#4d535b');
      part('block', 1.26, -.62, .1 + h / 2, .06, h - .3, 1.18, '#6c737b');
      if (!p2) {
        part('block', 1.3, -.62, 1.45, .05, .46, .46, '#a83a30', Math.PI / 4);
        shine(1.28, -.42, 1.95, .1, .8);
      } else {
        glow(1.27, -.62, .1 + h, .06, .1, 1.2, '#ff4a3a', .7);
      }
    } else if (type === 'duckKing') {
      // 鸭王：权杖加高，顶端宝珠外绕一圈金环，宝珠光随心跳闪烁。
      part('block', .83, 0, 1.6, .13, 1.1, .13, '#cfa654');
      part('smooth', .83, 0, 2.72, .5, .5, .5, '#e8c34e');
      part('drum', .83, 0, 2.72, .78, .06, .78, '#cfa654');
      glow(.83, 0, 2.74, .44, .4, .44, '#c9a4ff', .22 + .18 * beat);
    }
  }

  /**
   * M1：三名主角的造型。Q 版头身比约 1:1；眼睛在头顶前侧，45° 俯视也能看到；
   * 有脖子、上翘尾羽，持枪时两翼前伸抱枪。三人剪影各不相同：
   * 小黄圆润带背包，铁头宽肩带肩甲和护目镜，快羽修长带围巾飘带。
   * 布料用平涂色；金属件加亮色条和一点白色高光，读作“亮面”。
   */
  private heroDuck(
    part: (shape: Shape, dx: number, dy: number, z: number, w: number, h: number, d: number, col: string, extraAngle?: number, liftAngle?: number) => void,
    glow: (dx: number, dy: number, z: number, w: number, h: number, d: number, col: string, alpha?: number) => void,
    hero: string, body: string, gear: string, holding: boolean, walk: number, moving: number,
    wingRaise: number, gunRaise: number,
  ) {
    const tank = hero === 'tank', scout = hero === 'scout';
    const bw = tank ? 1.58 : scout ? 1.1 : 1.4;   // 身宽：铁头最宽，快羽最窄
    const bl = scout ? 1.66 : 1.48;               // 身长：快羽最修长
    const bh = scout ? 1.06 : 1.16;
    const shade = this.tintToward(body, '#2c2418', .3);
    const belly = this.tintToward(body, '#ffffff', .38);
    const shine = (dx: number, dy: number, z: number, w: number, d: number) => glow(dx, dy, z, w, .05, d, '#ffffff', .32);
    // 身体与浅色肚皮
    part('smooth', -.1, 0, .74, bl, bh, bw, body);
    part('smooth', .26, 0, .66, .86, .78, bw * .7, belly);
    // 上翘尾羽
    part('smooth', -.84, 0, 1.0, .52, .38, .6, body);
    part('crown', -1.08, 0, 1.26, .32, .46, .3, shade);
    for (const side of [-1, 1]) part('crown', -.98, side * .2, 1.14, .3, .32, .24, body, side * .45);
    // 脖子与大头
    part('smooth', .14, 0, 1.3, .74, .52, .74, body);
    const hz = 1.88;
    part('smooth', .22, 0, hz, 1.46, 1.36, 1.46, body);
    // 扁鸭嘴：上喙 + 下喙
    part('smooth', .98, 0, hz - .22, .76, .24, .66, '#f49b37');
    part('smooth', .9, 0, hz - .36, .6, .16, .52, '#d07022');
    // 眼睛：鸭子没有眼白，一颗放大的深色眼珠 + 一点高光。位置沉到脸部中央偏下，
    // 让头顶完整让给帽子/头带，不再和任何头饰抢位置。
    for (const side of [-1, 1]) {
      part('smooth', .7, side * .28, hz - .04, .5, .5, .38, '#171c20');
      glow(.9, side * .25, hz + .12, .1, .1, .1, '#ffffff', 1);
    }
    // 翅膀：持枪时前伸抱枪（右翼托枪身、左翼横过胸前扶枪），空手时贴在身侧
    if (wingRaise > 0) {
      for (const side of [-1, 1]) {
        const reach = .48 * Math.cos(wingRaise), lift = .48 * Math.sin(wingRaise);
        part('smooth', -.12, side * (bw * .39 + reach), 1.02 + lift, 1.16, .36, .45, shade, side * Math.PI / 2, wingRaise);
      }
    } else if (holding) {
      part('smooth', .44, .64, .98 + gunRaise * .26, .94, .36, .42, shade, .55, gunRaise * .48);
      part('smooth', .52, -.24, 1.02 + gunRaise * .22, .88, .32, .38, shade, -.8, gunRaise * .38);
      part('smooth', .86 - gunRaise * .24, .48, .98 + gunRaise * .54, .26, .24, .26, shade);
    } else {
      for (const side of [-1, 1]) part('smooth', -.18, side * bw * .47, .86, .98, .62, .34, shade, side * .1);
    }
    if (tank) {
      // 铁头：军绿钢盔（偏后，不挡眼睛）+ 推到盔顶的护目镜 + 宽肩甲 + 胸甲 + 背甲
      part('smooth', -.14, 0, hz + .42, 1.34, .74, 1.28, '#5d7a45');
      part('drum', -.06, 0, hz + .14, 1.5, .1, 1.56, '#3f5730');
      shine(-.2, -.2, hz + .78, .4, .3);
      for (const side of [-1, 1]) {
        part('drum', .44, side * .27, hz + .7, .32, .14, .32, '#262e30');
        part('drum', .46, side * .27, hz + .76, .22, .05, .22, '#6fb8d6');
        glow(.5, side * .24, hz + .8, .09, .04, .09, '#e6f8ff', .85);
        // 肩甲：亮面金属 + 边条 + 高光
        part('smooth', -.04, side * .88, 1.3, .9, .54, .66, '#76826a');
        part('block', .3, side * .9, 1.28, .12, .32, .5, '#4c5442');
        shine(-.06, side * .92, 1.56, .44, .28);
      }
      part('block', -.04, 0, hz + .7, .14, .08, 1.0, '#262e30');
      part('block', .6, 0, .9, .24, .78, 1.14, '#7d8870');
      part('block', .73, 0, 1.06, .04, .14, .86, '#b8c4a8');
      shine(.66, 0, 1.3, .2, .6);
      // 背甲：圆角甲壳 + 两道亮色加强筋
      part('smooth', -.8, 0, 1.08, .5, 1.0, 1.26, gear);
      for (const side of [-1, 1]) part('block', -.98, side * .3, 1.12, .1, .7, .1, '#a3ae92');
      shine(-.9, 0, 1.5, .26, .7);
    } else if (scout) {
      // 快羽：红围巾 + 两条随风飘动的长飘带 + 红头带（在眼睛上方，绕头顶）+ 轻背包
      const flap = Math.sin(this.animT * 9 + walk) * (.12 + .22 * moving);
      part('drum', .14, 0, 1.38, .94, .2, .92, '#d6403a');
      part('smooth', .52, .24, 1.3, .26, .24, .24, '#b52f2a');
      part('block', -.78, .18, 1.42, 1.4, .08, .26, '#d6403a', -.2 + flap);
      part('block', -.7, -.12, 1.32, 1.1, .07, .22, '#b52f2a', .14 - flap * .8);
      // 头带：按头围直径绕在额头（眼睛之上、颅顶之下），脑后在右后方打结并垂两条短带
      part('drum', .2, 0, hz + .3, 1.36, .15, 1.36, '#d6403a');
      part('drum', .2, 0, hz + .23, 1.4, .04, 1.4, '#b52f2a');
      part('smooth', -.44, .34, hz + .3, .26, .24, .3, '#b52f2a');
      for (const side of [-1, 1]) part('block', -.72, .34 + side * .12, hz + .18, .5, .07, .14, '#d6403a', side * .4 + flap * .4);
      // 轻背包：砂色包体 + 深色翻盖，俯视能看清是个包（不是一条带）
      part('smooth', -.74, 0, 1.14, .5, .8, .92, '#e8d8b4');
      part('block', -.82, 0, 1.5, .34, .12, .9, '#a8895f');
      part('block', -.98, 0, 1.2, .12, .3, .26, '#8a6f45');
      // 轻装：只留一条腰带，不再用整块胸板（整块胸板在俯视下读成肚子上的黑方块）
      part('drum', -.1, 0, .66, bl * .98, .12, bw * 1.02, gear);
      part('crown', .06, 0, hz + .72, .26, .4, .24, this.tintToward(body, '#ffffff', .2));
      part('crown', -.08, .1, hz + .66, .2, .3, .2, body, .5);
    } else {
      // 小黄：米白鸭舌帽（帽冠盖住头顶 + 前伸帽檐压在眼睛上方）+ 帽徽 + 大背包
      part('smooth', -.06, 0, hz + .38, 1.3, .76, 1.42, '#2f4a5c');  // 帽冠：贴着头的圆顶（像钢盔一样整体）
      part('smooth', -.02, 0, hz + .82, .32, .3, .32, '#e0b356');    // 绒球
      part('drum', .46, 0, hz + .44, .13, .05, .13, '#e0b356');      // 帽侧小扣
      part('smooth', -.8, 0, 1.14, .58, 1.0, 1.04, '#8d7448');       // 包体
      part('block', -.86, 0, 1.6, .58, .16, 1.0, '#5e5236');         // 翻盖
      part('block', -.88, 0, 1.42, .52, .1, .94, '#a98a55');         // 包口亮边
      for (const side of [-1, 1]) part('block', -.42, side * .44, 1.48, .5, .09, .14, '#5e5236'); // 肩带
      part('smooth', -.86, 0, 1.82, .4, .34, .92, '#c2a874');        // 睡袋卷
      for (const side of [-1, 1]) part('block', -.86, side * .42, 1.82, .4, .34, .06, '#5e5236');
      part('block', .48, -.52, .6, .28, .3, .22, gear);              // 腰包
    }
  }

  private bird(x:number,y:number,r:number,angle:number,body:string,gear:string,armed:boolean,walk:number,boss:boolean,chicken:boolean,_legacyFlash:boolean,_legacyRoll:boolean,bossType?:Enemy['type'],hero?:string,weaponId?:string,mods?:readonly TuneType[],motion?:BirdMotion) {
    // 显示尺寸放大：只放大模型，碰撞半径 r 在游戏逻辑里保持不变。
    r*=boss?ACTOR_VISUAL_SCALE_BOSS:ACTOR_VISUAL_SCALE;
    const m=motion;
    const celebration = m?.celebration;
    const time = celebration?.time ?? 0;
    const stage = THREE.MathUtils.smoothstep(time, 0, .23) * (1 - THREE.MathUtils.smoothstep(time, 1.15, EXTRACT_CELEBRATION_TIME));
    const cheer = celebration?.kind === 'cheer';
    const spin = celebration?.kind === 'spin';
    const salute = celebration?.kind === 'salute';
    const wingRaise = stage * (cheer ? 1.05 + Math.sin(time * 15) * .24 : spin ? .5 : 0);
    let hop = 0;
    if (cheer) hop = stage * .54 * Math.abs(Math.sin(time * 7));
    if (spin) hop = stage * .32 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(time, .16, 1.15));
    let saluteFlash = 0;
    if (salute) for (const shot of CELEBRATION_SHOTS) {
      if (time >= shot) saluteFlash = Math.max(saluteFlash, 1 - (time - shot) / .12);
    }
    // M2：二阶段与变身演出（只读 e.phase 的变化）。变身 0.6 秒内身体先鼓起再回落，并整体闪白。
    const tf=m?.transform??0;
    if(tf>0) r*=1+.16*Math.sin(Math.PI*(1-tf));
    const p2=boss&&(m?.phase??0)>0;
    const speed=m?Math.hypot(m.vx,m.vy):0;
    const moving=Math.min(1,speed/160);
    const rollP=m&&m.rollP>=0?Math.min(1,m.rollP):-1;
    const rolling=rollP>=0;
    const hit=m?Math.min(1,Math.max(0,m.hit)):0;
    const kickN=m?Math.min(1,Math.max(0,m.kick)/8):0;
    // 转身过渡：身体朝向以约 60ms 的时间常数追随瞄准方向；枪口始终指向真实瞄准方向。
    let yaw=angle;
    if(m) {
      const prev=this.bodyYaw.get(m.key);
      // 游戏暂停（frameDt 为 0）时直接对齐，避免暂停期间身体停在旧朝向。
      if(prev!==undefined && this.frameDt>0) {
        const diff=Math.atan2(Math.sin(angle-prev),Math.cos(angle-prev));
        yaw=prev+diff*Math.min(1,this.frameDt*16);
      }
      this.bodyYaw.set(m.key,yaw);
    }
    if(spin) yaw+=TAU*THREE.MathUtils.smoothstep(time,.15,1.18);
    const ca=Math.cos(yaw),sa=Math.sin(yaw),bob=Math.sin(walk)*r*.075*(rolling?0:1);
    const height=(celebration?.height??0)+hop*r;
    // 身体整体旋转：移动前倾、开火后仰、翻滚整圈前翻。
    const q=this.bodyQ.identity();
    let pivotZ=0;
    if(m) {
      if((m.fall??0)>0) {
        const fl=Math.hypot(m.rollDx,m.rollDy)||1;
        this.bodyAxis.set(m.rollDy/fl,0,-m.rollDx/fl);
        q.setFromAxisAngle(this.bodyAxis,(m.fall??0)*1.45);
      } else if(rolling) {
        const rl=Math.hypot(m.rollDx,m.rollDy)||1;
        this.bodyAxis.set(m.rollDy/rl,0,-m.rollDx/rl);
        q.setFromAxisAngle(this.bodyAxis,rollP*Math.PI*2);
        pivotZ=r*.95;
      } else {
        if(speed>1) {
          this.bodyAxis.set(m.vy/speed,0,-m.vx/speed);
          q.setFromAxisAngle(this.bodyAxis,.26*moving);
        }
        if(kickN>0) {
          this.bodyAxis.set(Math.sin(angle),0,-Math.cos(angle));
          q.premultiply(this.bodyQ2.setFromAxisAngle(this.bodyAxis,-.17*kickN));
        }
      }
    }
    const turned=m!==undefined&&(rolling||speed>1||kickN>0||(m.fall??0)>0);
    // 挤压拉伸：步伐起伏、待机呼吸、受击压缩、翻滚收身。
    const seed=m?(this.actorSeed.get(m.key)??this.actorSeed.set(m.key,Math.random()*6.28).get(m.key)!):0;
    const stretch=m&&!rolling?moving*.075*Math.sin(walk*2)+(1-moving)*.028*Math.sin(this.animT*3.1+seed)-hit*.1-(m.crouch??0)*.18:0;
    const sv=rolling?.8:1+stretch, sh=rolling?.86:1-stretch*.5;
    // 后坐让身体沿瞄准反方向后退；受击带短促抖动。
    const back=kickN*.16*r;
    const jx=-Math.cos(angle)*back+Math.sin(this.animT*97+seed)*hit*.12*r;
    const jy=-Math.sin(angle)*back+Math.cos(this.animT*83+seed)*hit*.12*r;
    const tint=(col:string)=>{
      let c=col;
      if(p2)c=this.tintToward(c,'#1c0f16',.3);          // 二阶段整体压暗
      if(tf>0)c=this.tintToward(c,'#ffffff',.7*tf);     // 变身闪白
      return hit>0?this.tintToward(c,'#ffffff',.78*hit):c;
    };
    const v=this.bodyV;
    const place=(dx:number,dy:number,z:number) => {
      v.set(r*(dx*ca-dy*sa)*sh,Math.max(.2,(z+bob/r)*r)*sv-pivotZ,r*(dx*sa+dy*ca)*sh);
      if(turned)v.applyQuaternion(q);
      return v;
    };
    const part=(shape:Shape,dx:number,dy:number,z:number,w:number,h:number,d:number,col:string,extraAngle=0,liftAngle=0) => {
      const p=place(dx,dy,z);
      this.stamp(shape,x+jx+p.x,y+jy+p.z,height+pivotZ+p.y,w*r*sh,h*r*sv,d*r*sh,tint(col),yaw+extraAngle,this.actorAlpha,0,liftAngle,turned?q:undefined);
    };
    /** 自发光部件（喷口火光、指示灯等），与 part 同一局部坐标系。 */
    const glow=(dx:number,dy:number,z:number,w:number,h:number,d:number,col:string,alpha=1) => {
      const p=place(dx,dy,z);
      this.stampGlow('round',x+jx+p.x,y+jy+p.z,height+pivotZ+p.y,w*r,h*r,d*r,col,yaw,alpha*this.actorAlpha);
    };
    // L3：投影改为半透明深色，跟随地面颜色变暗，不再是一块带描边的橄榄色饼。
    this.stamp('round',x+2,y+3,.2,r*2.1*(rolling?.8:1),.9,r*1.55*(rolling?.8:1),'#1b1d17',0,.5*this.actorAlpha);
    // 脚：前后迈步并交替抬起。
    const foot=Math.sin(walk)*.16;
    const liftL=m?Math.max(0,Math.sin(walk))*.26*moving:0, liftR=m?Math.max(0,-Math.sin(walk))*.26*moving:0;
    part('round',.1+foot,-.42,.12+liftL,.72,.24,.35,'#da893c');
    part('round',.1-foot,.42,.12+liftR,.72,.24,.35,'#da893c');
    const outfit = boss && bossType ? BOSS_OUTFITS[bossType] : undefined;
    const heroModel = !!hero && !boss;
    if (heroModel) {
      this.heroDuck(part, glow, hero!, body, gear, armed && !rolling, walk, moving, wingRaise, salute ? stage : 0);
    } else {
      part('round',-.04,0,.76 + Math.max(0, (outfit?.height ?? 1.42) - 1.55) / 2,
        outfit?.length ?? 1.98,outfit?.height ?? 1.42,outfit?.width ?? 1.53,outfit?.coat ?? body);
      for (const side of [-1, 1]) {
        part('round',-.43,side*(outfit ? outfit.width*.38 : .53),.79,1.02,.85,.46,outfit?.trim ?? gear);
      }
      // M2：鹅老大的长脖子——头整体抬高 0.55、前移 0.12。
      const gooseNeck=bossType==='goose', headZ=gooseNeck?2.1:1.55, headX=gooseNeck?.48:.36;
      if(gooseNeck) {
        part('round',.36,0,1.5,.62,.9,.6,body);
        part('round',.44,0,1.86,.5,.7,.5,body);
      }
      part('round',headX,0,headZ,1.3,1.33,1.3,body);
      part('round',headX+.63,0,headZ-.12,.82,.31,.75,'#f49b37');
      if (bossType !== 'goose') {
        for(const side of [-1,1])part('round',.74,side*.46,1.72,.2,.22,.14,'#262d26');
      }
    }
    if(chicken) {
      for(let i=0;i<3;i++)part('round',.05+i*.21,0,2.19,.28,.39,.22,'#d84e3d');
    } else if(boss) {
      // 每个 boss 独立的整套行头：头饰 + 身体衣物 + 背负装饰，不再共用"王冠"。
      if(bossType==='goose') {
        // 露出鹅头轮廓，宽版飞行员墨镜搭配单侧通讯耳机。
        part('block',1.05,0,2.37,.13,.075,.61,'#232728');
        part('round',.31,-.59,2.32,.30,.37,.18,'#42433b');
        part('block',.25,-.60,2.56,.065,.43,.065,'#5d6958');
        for(const side of [-1,1]) {
          part('round',1.02,side*.34,2.34,.28,.29,.43,'#171c21',-side*.25);
          part('block',1.13,side*.35,2.39,.055,.043,.22,'#6c7f79',-side*.25);
          part('block',.69,side*.44,2.35,.55,.07,.09,'#1a2027',side*.25);
          if(!p2)part('block',-.20,side*.68,1.27,.68,.14,.31,'#b18c46');   // 二阶段：肩章脱落
          part('block',.61,side*.24,1.09,.49,.18,.22,'#496246',side*.35);
          for(const dx of [.04,.34])part('drum',dx,side*.27,1.47,.115,.08,.115,'#b99045');
        }
        part('round',-1.02,0,.69,.55,1.06,1.48,'#253b31');
      } else if(bossType==='harborBoss') {
        // 海军船长帽：海蓝帽冠、深色前檐与黄铜锚徽。
        if(!p2) {  // 二阶段：船长帽被打飞
          part('round',.24,0,2.16,1.40,.22,1.44,'#223746');
          part('round',.11,0,2.34,1.14,.55,1.31,'#49687a');
          part('round',.76,0,2.12,.63,.12,.99,'#293337');
          part('block',.66,0,2.37,.11,.28,.10,'#c7a462');
          part('block',.70,0,2.30,.10,.07,.29,'#c7a462');
        }
        part('round',-.79,0,.83,1.16,1.21,1.92,'#234256');
        for(const side of [-1,1]) {
          part('block',.49,side*.36,1.34,.84,.21,.26,'#d1c3a2',side*.31);
          part('block',-.10,side*.99,1.17,.72,.22,.39,'#b99148');
          part('drum',.72,side*.29,1.37,.16,.1,.16,'#bd9549');
        }
        part('round',.40,.96,.91,1.28,.75,.62,'#32586d');
        part('block',1.09,1.04,1.02,.59,.28,.31,'#465862');
        part('block',1.36,.89,1.02,.28,.28,.61,'#91a1a1',.27);
        part('block',1.19,.68,1.02,.34,.25,.21,'#91a1a1',.42);
      } else if(bossType==='foundryBoss') {
        // 铜色铸造盔上的肋条和翻起的烟色护面罩。
        part('round',.18,0,2.09,1.42,.63,1.47,'#8b5d36');
        part('round',.36,0,2.03,1.50,.13,1.52,'#634438');
        part('round',.18,0,2.37,.91,.15,.19,'#bb864c');
        part('block',.79,0,2.19,.23,.32,.97,'#4a4240');
        part('block',.91,0,2.24,.05,.09,.74,'#815f46');
        if(!p2) {  // 二阶段：胸前护板脱落
          part('block',.98,0,.82,.34,1.29,1.44,'#915f3e');
          part('block',1.17,0,.75,.07,.86,1.15,'#aa6f45');
        }
        part('block',-.84,0,1.46,1.14,1.02,1.62,'#4c3d35');
        const ember=.5+.5*Math.sin(this.animT*6);
        for(const side of [-1,1]) {
          const stackHeight = side < 0 ? 2.56 : 2.25;
          part('block',-.12,side*1.04,1.16,.93,.64,.49,'#614236');
          part('drum',-.95,side*.51,stackHeight-.50,.44,1.04,.44,'#62534c');
          part('drum',-.95,side*.51,stackHeight,.56,.16,.56,'#3b312d');
          part('drum',-.95,side*.51,stackHeight+.09,.34,.025,.34,'#282122');
          glow(-.95,side*.51,stackHeight+.10,.17,.06,.17,'#d95a28',.30+ember*.28);
        }
      } else if(bossType==='broodQueen') {
        // 孵巢鸭后：金冠、叶绿围披和大型藤编蛋篮。
        part('round',.21,0,2.13,1.33,.22,1.40,'#615037');
        for (const side of [-1,1]) {
          part('round',.12,side*.43,2.27,.71,.21,.33,'#748354',side*.35);
          part('round',.50,side*.34,2.22,.44,.16,.21,'#939d5e',-side*.52);
        }
        part('drum',.29,0,2.29,.82,.15,.80,'#b98030');
        part('drum',.29,0,2.39,.76,.15,.75,'#efd070');
        for (let point = 0; point < 5; point++) {
          const tip = point * (Math.PI * 2 / 5);
          part('crown',.29+Math.cos(tip)*.29,Math.sin(tip)*.29,point===0?2.64:2.57,
            .23,point===0?.49:.37,.23,'#ffdb76');
        }
        part('crown',.62,0,2.52,.13,.18,.16,'#4c8e6c');
        if(!p2)for(const side of [-1,1])part('crown',-.35,side*.8,1.2,.76,1.1,.55,'#b3c678');  // 二阶段：叶披脱落
        part('round',-.82,0,1.16,1.14,.79,1.39,'#765637');
        part('drum',-.84,0,1.52,1.13,.12,1.38,'#aa8051');
        for (const [dx,dy] of [[-.56,0],[-.96,-.34],[-.96,.34]]) {
          part('round',dx,dy,1.65,.42,.57,.40,'#d7c38a');
        }
        for(const side of [-1,1])part('drum',-.1,side*.7,.75,.6,.42,.5,'#b3c678');
      } else if(bossType==='frostMarshal') {
        // 霜羽元帅：冰晶军帽 + 白色披风 + 冰蓝肩甲。
        part('round',.12,0,2.10,1.37,.62,1.46,'#425c76');
        for (const side of [-1,1]) part('round',.12,side*.58,1.86,.44,.55,.24,'#a4b4b5');
        part('block',.72,0,2.18,.19,.22,.96,'#557686');
        part('crown',.77,0,2.38,.24,.39,.30,'#8dbbc9');
        for (const side of [-1,1]) part('crown',.61,side*.21,2.32,.22,.25,.21,'#6a9bb0');
        part('round',-.91,0,.91,.78,1.42,1.60,'#9fbec4');
        part('block',.47,0,1.14,.78,.17,1.28,'#546c80');
        part('crown',-.65,-.56,1.55,.40,.68,.38,'#73adbd');
        part('crown',-.65,.56,1.55,.40,.68,.38,'#73adbd');
        if(!p2) {  // 二阶段：冰蓝肩甲碎裂
          for(const side of [-1,1])part('drum',-.2,side*.78,.9,.5,.36,.5,'#3d7791');
          for(const side of [-1,1])part('crown',-.2,side*.78,1.14,.32,.22,.32,'#d9f7ff');
        }
      } else if(bossType==='ironGuard') {
        // 铁壁统领：黑红重甲全套——头盔、巨型肩甲、正面撞角、红色目镜缝。
        part('round',.15,0,2.02,1.39,.71,1.41,'#514547');
        part('block',.61,0,2.17,.71,.18,1.22,'#6c5050');
        part('block',.91,0,1.81,.21,.36,.99,'#2c2625');
        part('block',1.03,0,1.89,.07,.10,.74,'#b17d39');
        for (const side of [-1,1]) part('block',.51,side*.57,1.68,.51,.45,.24,'#675251');
        if(!p2) {  // 二阶段：巨型肩甲脱落
          for(const side of [-1,1])part('drum',-.3,side*.85,1.0,.62,.6,.62,'#1a1013');
          for(const side of [-1,1])part('crown',-.3,side*.85,1.36,.4,.28,.4,'#3a1216');
        }
        part('block',-.36,0,.92,.66,1.2,1.52,'#2d0d12');
        part('block',.68,0,.81,.66,1.25,1.65,'#782e31');
        for(const side of [-1,1]) {
          part('block',.09,side*.84,1.25,1.17,.47,.53,'#4a3035');
          part('block',.35,side*.89,1.50,.58,.12,.43,'#a04438');
        }
      } else if(bossType==='duckKing') {
        // 鸭王：金冠 + 紫色披风 + 金权杖（权杖顶端发光宝石）。
        part('round',.22,0,2.29,.95,.51,1.01,'#723642');
        part('drum',.24,0,2.17,1.13,.17,1.13,'#be9048');
        for (let i=0;i<5;i++) {
          const a=i*Math.PI*2/5;
          part('crown',.24+Math.cos(a)*.43,Math.sin(a)*.43,2.38,.24,.44,.24,'#cfa654');
        }
        part('crown',.65,0,2.34,.17,.24,.17,'#983e41');
        part('block',-.5,0,1.05,.2,1.15,1.5,'#693a83');
        part('block',-.68,0,.7,.16,.75,1.0,'#8a5eb2');
        part('block',.83,0,1.18,.15,2.1,.15,'#8a5eb2');
        part('round',.83,0,2.22,.45,.4,.45,'#e8c34e');
        glow(.83,0,2.34,.5,.4,.5,'#c9a4ff',.55);
        part('round',-.48,0,.86,.82,.64,1.42,'#693a83');
        for(const side of [-1,1])part('drum',-.2,side*.78,.9,.44,.34,.44,'#4a2a5e');
      } else if(bossType==='flameAce') {
        // 烈焰王牌：飞行帽+风镜+围巾+救生背心，背负双喷气引擎（喷口喷火）。
        part('round',.18,0,2.10,1.26,.60,1.30,'#654b40');
        part('block',.77,0,2.16,.12,.10,.81,'#5b4436');
        for (const side of [-1,1]) {
          part('round',.14,side*.56,1.82,.42,.47,.23,'#895f41');
          part('round',.73,side*.35,2.18,.41,.34,.43,'#aa8552');
          part('round',.88,side*.36,2.19,.16,.26,.31,'#d29544');
        }
        part('drum',-.08,0,2.1,.98,.3,.92,'#e05a2c');
        part('block',-.62,0,1.72,.18,.72,1.0,'#ff8a3c');
        part('block',-.98,-.14,1.5,.14,.5,.6,'#ff9c4a');
        for(const side of [-1,1])part('round',-.22,side*.62,1.0,.78,.5,.5,'#ff8a3c');
        part('round',-.22,0,1.12,1.0,.36,.9,'#d94f2a');
        // 喷气背包：背后两只短舱 + 底部喷口火光（随时间闪烁）。
        for(const side of [-1,1]) {
          part('drum',-.81,side*.57,1.27,.52,1.05,.52,'#555050');
          part('drum',-.81,side*.57,.72,.45,.20,.45,'#2f2929');
          part('drum',-.81,side*.57,.61,.29,.06,.29,'#a75232');
        }
        const jet=.55+.45*Math.sin(this.animT*13);
        for(const side of [-1,1])glow(-.81,side*.57,.43,.24,.30+jet*.18,.24,'#df6529',.42+jet*.26);
      } else if(bossType==='radarWarden') {
        // 冰霜雷达官：兜帽+雪镜+背负旋转雷达碟 + 肩部小炮台，蓝白制服。
        part('round',.10,0,1.99,1.32,.86,1.39,'#41677a');
        for (const side of [-1,1]) part('round',.49,side*.54,1.86,.63,.42,.24,'#b4b8a8');
        part('block',.77,0,1.90,.31,.32,1.07,'#2c4353');
        part('round',.92,0,1.92,.23,.25,.92,'#609baa');
        part('block',.26,-.60,2.19,.09,.52,.09,'#688491');
        const sweep=this.animT*2.2;
        part('block',-.85,0,1.17,.74,.83,1.17,'#294854');
        part('drum',-.97,0,1.66,.31,.34,.31,'#557b8e');
        part('block',-.97,0,1.91,.74,.24,.22,'#6b9aa7',sweep);
        part('block',-.97,0,2.03,.55,.06,.14,'#45859a',sweep);
        part('drum',-.3,0,.9,1.15,.5,1.05,'#2f5f78');
        // 肩部小炮台：基座 + 指向朝向的短炮管。
        part('drum',-.29,.74,1.41,.53,.33,.53,'#4a5663');
        part('block',-.25,.74,1.59,.56,.28,.43,'#485866');
        for (const side of [-1,1])part('block',.12,.74+side*.11,1.62,.67,.12,.13,'#34424d');
      }
      if(bossType) {
        this.bossSignature(part,glow,bossType,p2);
        if(p2) {
          // 二阶段：眼睛发光（鹅老大在墨镜后透光）。
          const theme=BOSS_THEME[bossType]??DEFAULT_THEME;
          const eye=bossType==='ironGuard'?'#ff4a3a':theme.warn;
          const pulse=.75+.25*Math.sin(this.animT*9);
          for(const side of [-1,1]) {
            if(bossType==='goose')glow(1.06,side*.34,2.36,.3,.22,.34,eye,.9*pulse);
            else glow(.78,side*.44,1.74,.28,.24,.22,eye,.9*pulse);
          }
        }
      }
    } else {
      if (heroModel) {
        // M1：主角的帽子、装备在 heroDuck() 里整体建模。
      } else if (hero === 'tank') {
        // 铁头：圆圆的绿色军用头盔，灰绿重甲配色不变。
        part('drum', .26, 0, 1.86, 1.36, .12, 1.36, '#3f5730');
        part('round', .26, 0, 2.08, 1.18, .66, 1.22, '#5d7a45');
        part('round', .26, 0, 2.37, .54, .18, .54, '#6b8a50');
        part('block', .86, 0, 1.97, .32, .10, .82, '#3f5730');
        for (const side of [-1, 1]) part('block', .34, side*.58, 1.76, .14, .22, .12, '#38492b');
      } else if (hero === 'scout') {
        // 快羽：淡蓝鸭身 + 红色缎带，额带绕头、脑后蝴蝶结并留两条飘带。
        part('block', .92, 0, 1.94, .10, .12, .86, '#d6403a');
        for (const side of [-1, 1]) part('block', .46, side*.56, 1.94, .58, .10, .10, '#d6403a');
        part('round', -.22, 0, 1.92, .24, .24, .24, '#b52f2a');
        for (const side of [-1, 1]) part('round', -.34, side*.15, 1.99, .17, .15, .11, '#e0554c', side*.4);
        part('block', -.82, .10, 1.52, 1.08, .15, .28, '#d6403a', Math.sin(walk)*.18-.12);
        part('block', -.96, -.16, 1.40, .72, .13, .22, '#b52f2a', Math.sin(walk)*-.14+.10);
      } else if (bossType !== 'hen') {
        part('round',.28,0,2.05,1.27,.42,1.24,gear);
        part('block',.61,0,2.01,.93,.1,1.04,gear);
      }
      // 杂兵外观特征：一眼读出兵种。
      if(bossType==='armored') {
        part('drum',.3,0,2.55,1.0,.36,.94,'#59435b');
        part('round',.3,0,2.82,.6,.28,.6,'#48414e');
        for(const side of [-1,1])part('block',-.2,side*.85,1.3,.5,.6,.7,'#3c3440');
        part('block',-.68,0,1.23,.69,.73,1.08,'#514650');
        part('block',.65,0,.78,.53,.76,1.22,'#655762');
        for (const side of [-1,1]) part('block',.20,side*.70,1.09,.71,.38,.22,'#7b6a6c');
      } else if(bossType==='lookout') {
        part('block',.62,0,2.5,.85,.26,.4,'#3a3f45');
        part('round',.86,0,2.52,.22,.18,.22,'#9fe6ff');
        part('drum',-.55,0,1.35,.1,1.0,.1,'#5b6670',Math.PI/2);
        part('round',-.55,0,1.95,.22,.22,.22,'#ff5a4a');
      } else if(bossType==='shield') {
        part('block',1.14,-.41,1.03,.21,1.97,1.59,'#394754');
        part('block',1.27,-.41,1.05,.09,1.68,1.32,'#587e92');
        part('block',1.34,-.41,1.62,.095,.20,1.08,'#22323e');
        for (const side of [-1,1]) {
          part('block',1.35,-.41+side*.54,.43,.09,.27,.12,'#cdb174');
          part('round',-.28,side*.73,1.04,.81,.5,.41,'#626e79');
        }
        part('block',-.58,0,1.17,.69,.63,1.02,'#415363');
        part('drum',.3,0,2.5,.9,.3,.85,'#3f4a57');
      } else if(bossType==='elite') {
        part('drum',.28,0,2.56,.9,.3,.8,'#24282c',Math.PI/2);
        part('crown',.28,0,2.74,.3,.26,.3,'#d64545');
        part('block',-.4,0,1.6,.14,.7,1.5,'#c23b3b');
        part('block',-.79,0,1.16,.80,.67,.94,'#393638');
        part('block',-.93,-.33,1.77,.08,.79,.08,'#787467');
        part('round',-.93,-.33,2.17,.13,.15,.13,'#ad5540');
        part('block',.51,0,.91,.42,.62,1.11,'#515052');
        for (const side of [-1,1]) {
          part('block',.55,side*.27,1.15,.39,.31,.25,'#746a53');
          part('block',-.39,side*.67,.69,.51,.49,.26,'#47454a');
        }
      } else if(bossType==='hen') {
        // 投弹母鸡保留蛋囊和胸雷；短鸡冠、肉髯、扇尾和分层橙翅强化禽类轮廓。
        const henAccent=FEATHER_COLORS.hen[2];
        part('round',.52,0,.93,1.16,1.02,1.14,gear);
        part('round',.12,0,1.88,.42,.75,1.26,body);
        part('round',-.08,-.51,1.99,.37,.23,.30,body);
        part('round',-1.03,0,1.0,.48,.34,.46,body);
        for(let i=-2;i<=2;i++) {
          const fan=i/2;
          part('crown',-1.34-Math.abs(fan)*.05,fan*.40,1.05,.62,.34,.31,
            i%2===0?henAccent:body,fan*.24);
        }
        part('drum',-.56,0,1.33,.76,.26,.91,'#885732');
        for(const side of [-1,1])part('round',-.57,side*.23,1.50,.34,.42,.3,'#f7f3ea');
        part('round',.15,0,1.05,.34,.4,.3,'#33383c');
        part('round',.15,0,.82,.12,.14,.12,'#e8b13b');
        // Three low comb lobes sit on the crown rather than forming a tall cap.
        part('round',.29,0,2.23,.42,.18,.28,henAccent);
        for(const dx of [.12,.31,.49])part('crown',dx,0,2.34,.18,.16,.18,henAccent);
        // The small wattle hangs below the beak, clear of the face.
        part('round',1.04,0,1.14,.18,.36,.19,henAccent);
        part('round',1.08,0,1.00,.20,.20,.20,henAccent);
        // Three orange feather plates layer over each existing orange wing.
        for(const side of [-1,1]) {
          for(let i=0;i<3;i++) {
            const dx=-.72+i*.20;
            part('crown',dx,side*(.76+(1-i)*.035),.80,.38,.25,.22,
              i===1?gear:henAccent,side*.16);
          }
        }
      } else if(bossType==='bandit') {
        part('block',.3,0,2.5,.95,.24,.9,'#2f7d4f');
        part('block',-.35,0,1.75,.14,.6,1.3,'#d64545');
      }
    }
    if(salute && weaponId) {
      const grip=place(.74-.19*stage,.46+.14*stage,.98+.46*stage-.13*saluteFlash);
      this.stampGun(weaponId,x+grip.x,y+grip.z,height+grip.y,yaw,r*.65,mods,1.36*stage+.13*saluteFlash,saluteFlash);
    } else if(armed && !rolling) {
      // 开火判定改由后坐量 kick 驱动：刚开枪时 kick 最大，随后快速衰减，所以火光只闪一瞬。
      // 旧逻辑把 flash（受击计时）当成枪口火光，导致被打中的角色枪口发亮。
      const muzzle=kickN>.18;
      const gca=Math.cos(angle),gsa=Math.sin(angle);
      if (weaponId) {
        // 手持枪口相对角色：略偏前、偏右侧，抬到翅膀高度；开火时比身体多退半拍。
        // M1：主角枪模放大 1.3 倍，抬到两翼抱枪的位置。
        const gdx=(heroModel?.74:.62)-kickN*.28, gdy=heroModel?.46:.5, gz=heroModel?.98:.92;
        const gx=x+jx+r*(gdx*gca-gdy*gsa), gy=y+jy+r*(gdx*gsa+gdy*gca);
        const height=Math.max(.2,(gz+bob/r)*r)*.92*sv;
        const size=r*(heroModel?.65:.5); // 模型“米”→世界单位：枪模全长约 3 米，映射为约 1.5 倍角色半径（主角 ×1.3）
        this.stampGun(weaponId,gx,gy,height,angle,size,mods);
        const mz=heroModel?1.95:1.55;
        if (muzzle) this.stampGlow('round', x+jx+r*(mz*gca-gdy*gsa), y+jy+r*(mz*gsa+gdy*gca),
          height+.4*r, .55*r*kickN+.2*r,.5*r,.55*r*kickN+.2*r,'#ffdc66',angle,.55+.4*kickN);
      } else {
        part('block',.68-kickN*.28,.56,.86,1.22,.3,.26,'#414b47');
        part('block',1.35-kickN*.28,.56,.87,.47,.14,.15,'#2e3739');
        if(muzzle)part('crown',1.74,.56,.88,.7,.6,.55,'#ffdc66');
      }
    }
  }

  private bossBurstWarning(e: Enemy, range: number, windup: number) {
    const frost = e.type === 'frostMarshal';
    const progress = Math.max(0, Math.min(1, 1 - e.specialT / windup));
    const color = frost ? '#7bddff' : '#ffcc65';
    const pulse = .48 + progress * .22 + .16 * Math.sin(this.animT * 22);
    this.stamp('round', e.x, e.y, 1.5, range * 2, 2, range * 2, frost ? '#4a9fc3' : '#ba8032', 0, .15 + progress * .09);
    this.stamp('ring', e.x, e.y, 3, range * 2, 4.5, range * 2, frost ? '#237aab' : '#a07638', 0, .95);
    this.stampGlow('ring', e.x, e.y, 4, range * 2, 6, range * 2, color, 0, pulse);
    const inner = range * (.22 + progress * .75);
    this.stampGlow('ring', e.x, e.y, 4, inner * 2, 4, inner * 2, color, 0, pulse * .62);
    for (let i = 0; i < 20; i++) {
      const angle = i * TAU / 20;
      const x = e.x + Math.cos(angle) * range * .98;
      const y = e.y + Math.sin(angle) * range * .98;
      this.stamp(frost ? 'crown' : 'drum', x, y, 5 + progress * 4, 10, frost ? 14 : 3, 10, color, angle);
    }
  }

  private frostBurst({ x, y, range, age, duration }: BossBurst) {
    const t = age / duration;
    const fade = 1 - t;
    const radius = range * Math.min(1, .12 + 2.6 * t);
    if (t < .55) this.stampGlow('ring', x, y, 5, radius * 2, 7, radius * 2, '#9beaff', 0, .88 * fade);
    for (let i = 0; i < 62; i++) {
      const angle = i * 2.399963;
      const speed = .43 + (i % 11) * .054;
      const distance = Math.min(range * .98, (radius * .86 + range * t * .32) * speed);
      const px = x + Math.cos(angle) * distance, py = y + Math.sin(angle) * distance;
      if (i % 4 === 0) {
        const spread = 35 + (i % 7) * 9 + t * 50;
        this.stamp('round', px, py, 7 + t * 22, spread, spread * .28, spread * .69, '#b8eaff', angle, fade * .33);
        continue;
      }
      const height = 6 + Math.sin(Math.PI * t) * (23 + (i % 7) * 10);
      const length = 9 + (i % 5) * 4;
      this.stamp('crown', px, py, height, length * .46, length, length * .47,
        i % 3 ? '#8bddff' : '#e7fbff', angle, fade, .37, .47 + t);
      if (i % 5 === 0) this.stampGlow('round', px, py, height, 8, 8, 8, '#67dbff', 0, fade * .68);
    }
  }

  private coinBurst({ x, y, range, age, duration }: BossBurst) {
    const fade = Math.min(1, (duration - age) / .23);
    if (age < .42) this.stampGlow('ring', x, y, 5, range * 2, 6, range * 2, '#ffca64', 0, .74 * (1 - age / .42));
    for (let i = 0; i < 42; i++) {
      const angle = i * 2.399963;
      const distance = Math.sqrt((i + .5) / 42) * range * .93;
      const px = x + Math.cos(angle) * distance, py = y + Math.sin(angle) * distance;
      const fall = (age - (i % 9) * .046) / (.46 + (i % 4) * .045);
      if (fall < 0 || fall >= 1.34) continue;
      if (fall >= 1) {
        const impact = (fall - 1) / .34;
        const ring = 8 + impact * 20;
        this.stampGlow('ring', px, py, 3, ring, 3, ring, '#ffd989', 0, (1 - impact) * fade);
        continue;
      }
      const z = 6 + (122 + (i % 5) * 14) * (1 - fall * fall);
      const diameter = 13 + (i % 4) * 2;
      const spin = i + fall * TAU * 1.3;
      this.stamp('drum', px, py, z, diameter, 3.6, diameter, '#be7924', angle, fade, spin, spin * .35);
      this.stamp('drum', px, py, z, diameter * .75, 4.3, diameter * .75, '#ffe28a', angle, fade, spin, spin * .35);
      this.stampGlow('round', px, py, z + 15, 3, 20, 3, '#ffbd56', 0, fade * fall * .53);
    }
  }

  private vehicleFire(x: number, y: number, z: number, scale: number) {
    for (let i = 0; i < 4; i++) {
      const phase = this.animT * (13 + i * 1.7) + i * 2.4;
      const dx = (i - 1.5) * 12 * scale, dy = (i % 2 - .5) * 14 * scale;
      const h = (25 + Math.sin(phase) * 8 + i * 2) * scale;
      this.stamp('flame', x + dx, y + dy, z + h * .42, 18 * scale, h, 15 * scale, i % 2 ? '#f85820' : '#ff7d29', phase, .92);
      this.stampGlow('flame', x + dx, y + dy, z + h * .23, 11 * scale, h * .63, 9 * scale, '#ffc04e', phase, .84);
      const rise = (this.animT * .84 + i * .27) % 1;
      this.stampGlow('crown', x + dx - rise * 17, y + dy + rise * 5, z + rise * 75 * scale,
        4 * scale, 4 * scale, 4 * scale, '#ffac51', phase, (1 - rise) * .86);
    }
  }

  private rangeTankTurretColors(model: Exclude<MainBattleTankKind, 'tank'>) {
    const dark = model === 'range_t90' ? '#344337'
      : model === 'range_leopard2' ? '#67573d'
      : model === 'range_challenger2' ? '#374238'
      : model === 'range_type99' ? '#3e4936' : '#4c4b38';
    const accent = model === 'range_t90' ? '#87936a'
      : model === 'range_leopard2' ? '#e0c982'
      : model === 'range_challenger2' ? '#778266'
      : model === 'range_type99' ? '#a3a16f' : '#b5a878';
    return { dark, accent };
  }

  private rangeTankTurret(model: Exclude<MainBattleTankKind, 'tank'>, part: ModelPart,
    green: string, dark: string, accent: string) {
    part('drum', 5, 0, 37.2, 38, 1.4, 38, accent);
    if (model === 'range_t90') {
      // Low cast turret and prominent reactive-armor tiles identify the T-90 silhouette.
      part('drum', 5, 0, 37, 47, 14, 43, dark);
      part('tankArmor', -6, 0, 42, 52, 16, 45, green);
      for (const side of [-1, 1]) for (let i = 0; i < 4; i++)
        part('block', -24 + i * 13, side * 20, 46, 11, 8, 4, i % 2 ? accent : '#798264', 0, 1, -.25);
      part('drum', 15, 11, 48, 16, 4, 14, dark);
      part('block', 20, 11, 51, 4, 2, 3, '#d8bd68');
    } else if (model === 'range_leopard2') {
      // Broad wedge turret, spaced side skirts and German three-tone panels.
      part('tankArmor', 2, 0, 41, 60, 18, 47, green);
      part('block', -19, 0, 46, 24, 9, 49, accent, 0, 1, -.24);
      part('block', 4, -21, 45, 30, 12, 5, '#424a3f');
      part('block', 5, 21, 45, 30, 12, 5, '#8d704d');
      part('block', 24, -12, 49, 14, 6, 10, '#b7aa80');
      part('round', 19, 12, 53, 10, 8, 10, '#d0c79f');
    } else if (model === 'range_challenger2') {
      // Long, heavy hull and large box turret with extra cheek armour.
      part('tankArmor', 1, 0, 42, 59, 21, 51, green);
      part('block', -20, 0, 47, 25, 16, 52, dark, 0, 1, -.12);
      part('block', -6, -25, 43, 32, 13, 7, '#89906d');
      part('block', -6, 25, 43, 32, 13, 7, '#475548');
      part('block', 20, -13, 49, 18, 8, 12, accent);
      part('block', 20, 13, 49, 18, 8, 12, '#6c745c');
      part('block', 19, 0, 56, 13, 9, 17, '#3c453b');
    } else if (model === 'range_type99') {
      // Sloped low-profile turret, modular side ERA and restrained two-tone digital panels.
      part('tankArmor', 1, 0, 40, 57, 17, 45, green);
      part('block', -18, 0, 45, 24, 11, 44, accent, 0, 1, -.3);
      for (const side of [-1, 1]) for (let i = 0; i < 3; i++)
        part('block', -16 + i * 15, side * 22, 44, 13, 11, 5, i % 2 ? '#8c8a5a' : '#495b42');
      part('block', 16, 0, 49, 17, 9, 20, '#b4a777');
      part('block', 23, -12, 48, 14, 6, 12, dark);
      part('block', 23, 12, 48, 14, 6, 12, '#515b40');
    } else {
      // K2 Black Panther: compact angular turret and visible sensor housings.
      part('tankArmor', 1, 0, 40, 56, 17, 43, green);
      part('block', -19, 0, 45, 23, 11, 43, accent, 0, 1, -.28);
      part('block', 2, -18, 46, 28, 9, 8, dark);
      part('block', 2, 18, 46, 28, 9, 8, '#414b3c');
      part('block', 18, 0, 49, 19, 9, 22, '#756b4b');
      part('block', 25, -8, 54, 8, 6, 7, '#394b47');
      part('block', 25, 8, 54, 8, 6, 7, '#374944');
      part('drum', 16, 0, 54, 10, 5, 10, '#b9aa76');
    }
    part('tankBarrel', -48, 0, 46, model === 'range_challenger2' ? 65 : 69, 5.5, 5.5, '#414940');
    part('tankBarrel', -82, 0, 46, 13, 8, 8, '#717a69');
    part('block', -89, 0, 46, 4, 4, 10, '#26302b');
  }

  private vehicleFragment(kind: VehicleKind, fragment: VehicleFragment) {
    const { x, y, z, side, yaw, tumble, landed } = fragment;
    if (fragment.kind === 'wing') {
      const cargo = kind === 'transport';
      const wing = cargo ? (side < 0 ? 'cargoWingLeft' : 'cargoWingRight') : (side < 0 ? 'fighterWingLeft' : 'fighterWingRight');
      this.stamp(wing, x, y, z, 1, 1, 1, '#8c8771', yaw, 1, landed ? .09 : tumble * .6, landed ? .13 : tumble);
      if (cargo) {
        for (const offset of [-12, 13]) {
          const dx = offset * side;
          this.stamp('round', x + Math.cos(yaw) * dx, y + Math.sin(yaw) * dx, z - (landed ? 1 : 4),
            13, 12, 26, '#5c584e', yaw, 1, landed ? .1 : tumble * .6, landed ? .13 : tumble);
        }
      }
      this.vehicleFire(x, y, z + 1, landed ? .43 : .37);
      return;
    }
    if (isMainBattleTank(kind) && kind !== 'tank') {
      const rotation = this.fragmentRotation.setFromEuler(this.fragmentEuler.set(
        landed ? 0 : tumble * .6, -yaw, landed ? 0 : tumble));
      const part: ModelPart = (shape, dx, dy, height, w, h, d, color, pitch = 0, opacity = 1, roll = 0) => {
        const offset = this.fragmentOffset.set(dx - 5, height - 44, dy).applyQuaternion(rotation);
        this.stamp(shape, x + offset.x, y + offset.z, z + offset.y + (landed ? 8 : 0),
          w, h, d, color, 0, opacity, pitch, roll, rotation);
      };
      const { dark, accent } = this.rangeTankTurretColors(kind);
      this.rangeTankTurret(kind, part, '#71665a', dark, accent);
      return;
    }
    const tank = kind === 'tank';
    const width = tank ? 53 : kind === 'aav' ? 24 : 27;
    this.stamp('tankArmor', x, y, z, width, tank ? 16 : 12, tank ? 44 : 26, '#797063', yaw, 1,
      landed ? .39 : tumble * .6, landed ? .65 : tumble);
    const separation = tank ? (landed ? 40 : 36) : (landed ? 25 : 15);
    const barrelYaw = yaw + (landed ? .85 : 0);
    this.stamp('tankBarrel', x - Math.cos(yaw) * separation, y - Math.sin(yaw) * separation,
      z + (landed ? -3 : 4), tank ? (landed ? 42 : 61) : (landed ? 18 : 25), tank ? 6 : 4, tank ? 6 : 4,
      '#4e453d', barrelYaw, 1, 0, landed ? .13 : tumble);
    if (landed) {
      for (const offset of [-13, 13]) this.stamp('crown', x + offset, y - 14, 3, 9, 6, 7, '#65594d', yaw + offset);
    }
  }

  private burningGround(f: FireZone) {
    if (f.hostile && this.mapId === 'hatchery') { this.sporeGround(f); return; }
    if (f.hostile) this.decal('crater', f.x, f.y, f.r * 2.3, f.x * .041 + f.y * .063, .7 * Math.min(1, Math.max(0, (f.dur - f.t) / .8)), '#b89070');
    const fade = Math.min(1, Math.max(.18, (f.t + .12) / .25), Math.max(0, (f.dur - f.t) / .8));
    if (fade <= 0) return;
    const seed = f.x * .041 + f.y * .063;
    this.stamp('groundPatch', f.x, f.y, .9, f.r * 2, 1, f.r * 2, '#372622', seed, fade * .49);
    this.stamp('ring', f.x, f.y, 1.5, f.r * 2, 2.5, f.r * 2, '#ac6c3c', 0, fade * (f.hostile ? .30 : .18));
    const count = Math.max(9, Math.min(17, Math.round(f.r / 7)));
    for (let i = 0; i < count; i++) {
      const angle = seed + i * 2.39996;
      const radius = Math.sqrt((i + .5) / count) * f.r * .8;
      const x = f.x + Math.cos(angle) * radius, y = f.y + Math.sin(angle) * radius;
      const phase = this.animT * (2.1 + i % 3 * .27) + i * 1.73 + seed;
      const flicker = .68 + .19 * Math.sin(phase * 4) + .13 * Math.sin(phase * 7.3);
      const width = (9 + i % 4 * 2) * (.74 + fade * .26);
      const height = (31 + i % 5 * 7) * flicker * (.68 + fade * .32);
      const direction = .32 * Math.sin(phase * 1.4) + .4;
      this.stamp('flame', x, y, 2 + height / 2, width, height, width * .76, i % 3 ? '#ed4d1d' : '#ed6824',
        direction, fade * .92, -.12);
      this.stampGlow('flame', x + 1.1, y + 2, 2 + height * .29, width * .63, height * .57, width * .60, '#ffbe58',
        direction, fade * .75);
      if (i % 3 !== 0) continue;
      const ash = phase * .22 - Math.floor(phase * .22);
      this.stamp('round', x + ash * 27, y + ash * 14, 26 + ash * 58,
        12 + ash * 26, 12 + ash * 19, 12 + ash * 22, '#473c3b', direction, (1 - ash) * fade * .58);
      const ember = phase * .67 - Math.floor(phase * .67);
      this.stampGlow('crown', x + ember * 18, y - ember * 6, 8 + ember * 43,
        2.3, 5 - ember * 3, 2.3, '#ffb455', 0, fade * (1 - ember) * .85);
    }
  }

  private drawProjectile(b: ProjectileVisual, zoom: number) {
    const { angle, length, width, trail } = projectileFrame(b, zoom);
    const edge = b.color ?? PROJECTILE_EDGE;
    const z = b.z ?? 17;
    const depth = width * (b.shape === 'sphere' || b.shape === 'oval' ? .88 : .24);
    if (trail > 1) {
      const offset = (length * .7 + trail) / 2;
      this.stamp('spindle', b.x - Math.cos(angle) * offset, b.y - Math.sin(angle) * offset, z,
        trail + length * .2, depth * .4, width * .28, edge, angle, .55);
    }
    this.stamp(b.shape, b.x, b.y, z, length, depth, width, edge, angle);
    this.stampGlow(b.shape, b.x, b.y, z + depth * .22 + .4,
      length * PROJECTILE_INNER, depth * PROJECTILE_INNER, width * PROJECTILE_INNER, PROJECTILE_CORE, angle, .94);
  }

  render(g: Game) {
    if(g.map!==this.map) {
      this.removeTerrain(); this.map=g.map; this.terrain=createTerrain(g); this.scene.add(this.terrain);
      this.scene.background = new THREE.Color(SCENE_BG[g.mapId] ?? SCENE_BG.island);
    }
    this.frameDt = Math.min(.1, Math.max(0, g.realT - this.animT));
    this.animT = g.realT;
    if (this.combatFeedback(g)) return; // D：顿帧期间保留上一帧画面，逻辑照常推进。
    const center=this.screenToWorld(g,this.width/2,this.height/2);
    const hw=this.width/(2*g.cam.zoom),hh=this.height/(2*g.cam.zoom);
    Object.assign(this.camera,{left:-hw,right:hw,top:hh,bottom:-hh});
    this.camera.position.set(center.x,2600,center.y+2600); this.camera.lookAt(center.x,0,center.y); this.camera.updateProjectionMatrix();
    for (const batch of this.batches.values()) batch.used = 0;
    for (const batch of this.gunBatches.values()) batch.used = 0;
    this.shadowUsed = 0;
    if (this.marks) this.marks.used = 0;
    // Glow instances are rebuilt each frame, just like opaque scenery and actors.
    // Keeping the last frame's count leaves old lights behind when a boss moves.
    for (const batch of this.glowBatches.values()) batch.used = 0;
    this.mapId = g.mapId;
    this.beginDecals();
    const visible=(x:number,y:number,margin=100)=>Math.abs(x-center.x)<hw+margin && Math.abs(y-center.y)<hh/tilt+margin;
    for(const s of g.map.solids)if(visible(s.x,s.y,Math.max(s.w,s.h)+100))this.cover(s,g);
    for(const floor of g.map.floors)if(visible(floor.x+floor.w/2,floor.y+floor.h/2,Math.max(floor.w,floor.h)))this.house(floor,g);
    for (const prop of g.map.props) {
      const arch = prop.kind === 'triumphal_arch';
      const truck = prop.americanRig ? americanTruck(prop.kind) : undefined;
      const halfW = truck ? Math.abs(Math.cos(prop.rot)) * truck.footprint[0] + Math.abs(Math.sin(prop.rot)) * truck.footprint[1] : 0;
      const halfH = truck ? Math.abs(Math.sin(prop.rot)) * truck.footprint[0] + Math.abs(Math.cos(prop.rot)) * truck.footprint[1] : 0;
      if (!visible(prop.x, prop.y, truck ? Math.max(halfW, halfH) * prop.scale + 70 : arch ? 240 : 120)) continue;
      this.actorAlpha = this.behindPlayer(g, prop.x, prop.y, (truck ? halfW * 2 : arch ? 252 : 100) * prop.scale,
        (truck ? halfH * 2 : arch ? 76 : 100) * prop.scale, arch ? 221 : 70) ? .22 : 1;
      this.lowPolyProp(prop);
      this.actorAlpha = 1;
    }
    for (const v of g.vehicles) {
      for (const part of v.wreck?.fragments ?? []) {
        if (visible(part.x, part.y, 195)) this.vehicleFragment(v.kind, part);
      }
      const owner = v.airstrike ? this.airstrikeOwner(g, v) : '';
      if (!visible(v.x, v.y, 215)) continue;
      if (v.airstrike && owner === 'foundryBoss') { this.slagDrone(v); continue; }
      if (v.airstrike && owner === 'ironGuard') { this.armoredTransport(v); continue; }
      if (v.airstrike && owner === 'broodQueen') {
        // 孵化场的“孢子云”投放者画成一团飞行孢子囊，而不是战斗机（判定不变）。
        const z = v.altitude;
        this.stamp('round', v.x + 6, v.y + 8, .3, 54, 1, 40, '#1b1d17', 0, .35);
        for (let k = 0; k < 5; k++) {
          const a = k * TAU / 5 + this.animT * 1.4;
          const bob = Math.sin(this.animT * 5 + k) * 3;
          this.stamp('round', v.x + Math.cos(a) * 14, v.y + Math.sin(a) * 10, z + bob, 20, 18, 20, k % 2 ? '#6f7f3a' : '#8a9a48');
        }
        this.stamp('round', v.x, v.y, z + 6, 26, 24, 26, '#9fb050');
        this.stampGlow('round', v.x, v.y, z + 8, 18, 14, 18, '#c8f07a', 0, .6);
        continue;
      }
      const def = VEHICLES[v.kind];
      const facing = v.kind === 'howitzer' ? v.aim : v.heading;
      const rotation = facing + (def.movement === 'air' ? Math.PI / 2 : Math.PI);
      this.lowPolyProp({ kind: VEHICLE_MODEL[v.kind], x: v.x, y: v.y, rot: rotation, scale: 1,
        paint: v.wreck ? '#504a43' : v.paint }, v);
      if (v.wreck) this.vehicleFire(v.x, v.y, v.altitude + (def.movement === 'air' ? 22 : 25), v.kind === 'transport' ? 1.32 : 1);
      if (v === g.nearVehicle || v === g.activeVehicle) {
        this.stampGlow('ring', v.x, v.y, 2, def.radius * 2.36, 3, def.radius * 2.36, '#ffdb74', 0, .72);
      }
    }
    for (const drone of g.rangeDrones) {
      if (drone.reset > 0 || !visible(drone.x, drone.y, 170)) continue;
      const rotation = drone.heading + Math.PI / 2;
      this.stamp('fighterHull', drone.x, drone.y, drone.altitude, .36, .5, .36, '#de884b', rotation);
      this.stamp('fighterWing', drone.x, drone.y, drone.altitude - 1, .36, .5, .36, '#c77949', rotation);
      this.stampGlow('round', drone.x, drone.y, drone.altitude + 3, 7, 4, 7, '#ffdd83', 0, .9);
    }
    for (const bomb of g.rangeBombs) {
      if (bomb.napalm && this.mapId === 'hatchery') {
        if (visible(bomb.x, bomb.y, 155)) {
          this.stamp('round', bomb.x, bomb.y, bomb.z, 13, 13, 13, '#8a9a48');
          this.stampGlow('round', bomb.x, bomb.y, bomb.z, 9, 9, 9, '#c8f07a', 0, .7);
          this.stamp('ring', bomb.x, bomb.y, 2, 34, 3, 34, '#9bd65a');
        }
        continue;
      }
      if (visible(bomb.x, bomb.y - bomb.z, 155))
        this.drawProjectile({ ...bomb, w: 4, shape: 'bomb' }, g.cam.zoom);
      if (visible(bomb.x, bomb.y, 155))
        this.stamp('ring', bomb.x, bomb.y, 2, 34, 3, 34, PROJECTILE_CORE);
    }
    const stages = g.map.gauntlet;
    if (g.mode !== 'demo' && stages) for (let i = 0; i < stages.length - 1; i++) {
      const { x, y } = stages[i].entrance;
      if (!visible(x, y)) continue;
      const open = i <= g.gauntletStage;
      for (const side of [-1, 1]) {
        const lx = x + side * 68, ly = y - 27;
        this.stamp('block', lx, ly, 6, 15, 12, 15, '#484240');
        this.stamp('block', lx, ly, 14, 12, 5, 12, open ? '#4cb486' : '#d65044');
        this.stampGlow('block', lx, ly, 17, 10, 4, 10, open ? '#68ffae' : '#ff6352', 0, .85);
      }
    }
    const entrance = stages?.[g.gauntletStage]?.entrance;
    if (g.mode !== 'demo' && entrance && visible(entrance.x, entrance.y)) {
      const { x, y } = entrance;
      const pulse = .74 + .18 * Math.sin(this.animT * 5);
      this.stamp('ring', x, y, 1.5, 50, 4, 50, '#ffd467', 0, pulse);
      for (const side of [-1, 1]) {
        this.stamp('block', x + side * 6, y, 3, 17, 2, 4, '#fff0aa', side * Math.PI / 4, pulse);
      }
    }
    for (const pad of g.map.pads) {
      const x = pad.x + pad.w / 2, y = pad.y + pad.h / 2;
      if (pad.type !== 'field' || !visible(x, y, Math.max(pad.w, pad.h) / 2)) continue;
      for (const row of fieldRows(pad))
        this.stamp('block', x, row, 1.8, pad.w - FIELD_INSET * 2, 3.6, 9, '#785837');
    }
    for (const crop of g.map.decor) {
      if (crop.t !== 4 || !visible(crop.x, crop.y, 14)) continue;
      const { x, y, s, c, rot } = crop;
      this.stamp('crown', x, y, s * 1.1 + 3, s * 1.8, s * 2.25, s * 1.45, c % 2 ? '#75974c' : '#9ba751', rot);
      this.stamp('crown', x, y, s * 1.85 + 3, s * .9, s * 1.5, s * .85, c === 3 ? '#d1af59' : '#aab563', rot + .7);
    }
    for(const t of g.map.trees) {
      if(!visible(t.x,t.y,t.r*4))continue;
      this.softShadow(t.x, t.y, t.r * 2.6, t.r * 2.3, .34);
      const clear=g.mode!=='demo' && Math.abs(t.x-g.player.x)<t.r+12 && t.y>=g.player.y-t.r && t.y-g.player.y<3*t.r;
      if (t.kind === 'mushroom') {
        const { x, y, r, v } = t;
        const angle = v * 1.7 + x * .01;
        const [shape, color, rim, height] = MUSHROOM_VARIANTS[v];
        this.stamp('round', x, y, .35, r * 1.58, .45, r * 1.1, '#40382e', angle, .27);
        this.stamp('drum', x, y, r * .44, r * .35, r * .88, r * .35, '#d5bb92', angle, clear ? .18 : 1);
        if (clear) continue;
        this.stamp('drum', x, y, r * .88, r * 1.47, r * .1, r * 1.39, rim, angle);
        this.stamp(shape, x, y, r * (.88 + height * .45), r * 1.62, r * height, r * (v === 2 ? 1.31 : 1.54), color, angle);
        if (v === 0) for (let i = 0; i < 4; i++) {
          const dotAngle = angle + i * 2.4;
          const offset = r * (.18 + (i % 2) * .24);
          this.stamp('round', x + Math.cos(dotAngle) * offset, y + Math.sin(dotAngle) * offset,
            r * (i % 2 ? 1.35 : 1.47), r * .21, r * .075, r * .17, '#f5e0b3', angle);
        }
        continue;
      }
      this.stamp('round',t.x+t.r*.15,t.y-t.r*.18,.4,t.r*1.85,.5,t.r*1.65,'#3c513a',0,.25);
      if (t.kind === 'cedar') {
        const { x, y, r, v } = t;
        this.stamp('drum', x, y, r * .43, r * .33, r * .86, r * .33, '#68564d', 0, clear ? .18 : 1);
        if (clear) continue;
        const height = 1 + v * .08;
        for (let tier = 0; tier < 4; tier++) {
          const z = r * (.91 + tier * .51) * height;
          const width = r * (1.60 - tier * .26);
          const coneHeight = r * (1.21 - tier * .09) * height;
          this.stamp('pine', x, y, z, width, coneHeight, width, CEDAR_COLORS[tier], v * .9 + tier * .2);
          if ((tier + v) % 3 !== 0) this.stamp('pine', x, y, z + coneHeight * .19, width * .68, coneHeight * .71, width * .68,
            tier === 3 ? '#d9e9e3' : '#bdd2cb', v * .9 + tier * .2);
        }
        continue;
      }
      if (g.mapId === 'hatchery') {
        const { x, y, r, v } = t;
        this.stamp('drum', x, y, r*.66, r*.48, r*1.32, r*.48, '#5d4634', 0, clear ? .18 : 1);
        if (clear) continue;
        const angle = v * 2.1 + x * .03;
        for (const [offset, height, width, color] of [[0,1.74,1.7,'#536d40'],
          [-.51,1.4,1.29,'#48603b'], [.53,1.64,1.35,'#64804a']] as const) {
          this.stamp('crown', x + Math.cos(angle)*r*offset, y + Math.sin(angle)*r*offset,
            r*height, r*width, r*1.3, r*width*.85, color, angle);
        }
        this.stamp('crown', x-r*.12, y-r*.14, r*2.07, r*1.08, r*.74, r*.98, '#829359', angle);
        continue;
      }
      if (g.mapId === 'mausoleum' && !t.kind) {
        const { x, y, r, v } = t;
        this.stamp('drum', x, y, r*.42, r*.46, r*.84, r*.46, '#53463a', 0, clear ? .18 : 1);
        if (clear) continue;
        this.stamp('pine', x, y, r*1.22, r*1.54, r*1.6, r*1.54, '#314d42', v);
        this.stamp('pine', x, y, r*1.88, r*1.23, r*1.55, r*1.23, '#446755', v+.2);
        this.stamp('pine', x, y, r*2.48, r*.89, r*1.5, r*.89, '#5f7c64', v+.4);
        continue;
      }
      // 阔叶树：参考图里“蓬松的毛绒球 + 灯芯绒树干”，一树一球。
      const leaf = PLUSH_TREE[g.mapId] ?? PLUSH_TREE.island;
      this.stamp('drum',t.x,t.y,t.r*.86,t.r*.62,t.r*1.72,t.r*.62,leaf.trunk,0,clear ? .18 : 1);
      if(clear)continue;
      const warm = t.v % 2 > 1 ? leaf.canopyLight : leaf.canopy;
      this.stamp('crown',t.x,t.y,t.r*2.42,t.r*2.34,t.r*2.92,t.r*2.2,warm,t.v);
    }
    for(const e of g.extracts) {
      this.stamp('ring',e.x,e.y,1,e.r*2,6,e.r*2,'#79f6aa');
      const pulse=.45+.48*((g.realT*.65)%1);
      this.stamp('ring',e.x,e.y,1.25,e.r*2*pulse,4,e.r*2*pulse,'#b5ffce');
    }
    // --- 空军基地首领的地面预警：航线、落点、地雷与冰墙 ---
    for(const e of g.enemies) {
      if(e.dead||e.special!=='newWind')continue;
      const enc=e.def.encounter;
      const phase=enc?.phases[e.skillPhase];
      const progress=phase&&phase.windup>0?1-e.specialT/phase.windup:0;
      const kind=e.castSkill?SKILL_BASE[e.castSkill]??e.castSkill:null;
      if(e.lines.length) {
        const rec=this.recentLines.find(r=>r.e===e);
        if(rec) rec.lines=e.lines; else { this.recentLines.push({e,lines:e.lines}); if(this.recentLines.length>8) this.recentLines.shift(); }
      }
      this.newMoveTelegraph(e,progress);
      if(kind==='strafe'||kind==='napalm') {
        for(const line of e.lines) {
          const len=Math.hypot(line.x1-line.x0,line.y1-line.y0);
          const ang=Math.atan2(line.y1-line.y0,line.x1-line.x0);
          const mx=(line.x0+line.x1)/2,my=(line.y0+line.y1)/2;
          const theme=BOSS_THEME[e.type];
          const spore=kind==='napalm'&&(this.mapId==='hatchery'||e.castSkill==='sporeSplit');
          const slag=e.castSkill==='slagRain';
          const color=spore?'#9bd65a':slag?'#ff7a2a':theme?.warn??(kind==='strafe'?'#ff5a4a':'#ff8a3c');
          this.stamp('block',mx,my,1.2,len,.8,line.w,color,ang,.18);
          if(kind==='strafe') {
            // 扫射：弹道虚线，沿航线向前流动。
            const dash=46,gap=34,offset=(g.realT*260)%(dash+gap);
            for(let d=-offset;d<len;d+=dash+gap) {
              const a0=Math.max(0,d),a1=Math.min(len,d+dash);
              if(a1<=a0)continue;
              const c=(a0+a1)/2/len;
              this.stamp('block',line.x0+(line.x1-line.x0)*c,line.y0+(line.y1-line.y0)*c,1.5,a1-a0,1,9,theme?.accent??color,ang,.9);
            }
          } else {
            // 投弹/孢子云：沿线一串落点圈，依次点亮。
            const n=Math.max(4,Math.floor(len/150));
            for(let k=0;k<n;k++) {
              const c=(k+.5)/n,lit=((g.realT*1.8-c)%1+1)%1;
              this.stamp('ring',line.x0+(line.x1-line.x0)*c,line.y0+(line.y1-line.y0)*c,1.4,line.w*1.3,3,line.w*1.3,color,0,.45+.4*(1-lit));
            }
          }
          const sweep=(g.realT*2.4)%1;
          const hx=line.x0+(line.x1-line.x0)*sweep,hy=line.y0+(line.y1-line.y0)*sweep;
          this.stampGlow('groundPatch',hx,hy,2,line.w*1.1,1,line.w*1.1,color,ang,.36);
        }
      }
      if(kind==='scan') {
        // 雷达扇形随蓄力扫过，蓝线扫到谁谁被锁定。
        const beamA=e.scanA+progress*2.4;
        const range=e.scanR;
        for(let k=0;k<3;k++) {
          const a=beamA-k*.05;
          this.stampGlow('block',e.x+Math.cos(a)*range/2,e.y+Math.sin(a)*range/2,3,range,4+k*3,4+k*3,'#4ad1ff',a,.42-k*.12);
        }
        this.stampGlow('disc',e.x,e.y,4,46,8,46,'#7fd8ef',beamA,.5);
      }
      if(kind==='icewall') {
        for(const line of e.lines) {
          const len=Math.hypot(line.x1-line.x0,line.y1-line.y0);
          const ang=Math.atan2(line.y1-line.y0,line.x1-line.x0);
          this.stamp('block',(line.x0+line.x1)/2,(line.y0+line.y1)/2,10,len,line.w,line.w,'#a8e4f5',ang,.3);
        }
      }
      const markStyle=this.mineStyle();
      for(const mark of e.marks) {
        const pulse=.5+.5*Math.sin(g.realT*9+mark.x);
        // 布雷落点：按战区换色（船长深海蓝+黄铜、鸭后草褐+蛋巢），落点贴花随蓄力显形。
        const ring=!mark.mine?'#ffb37a':markStyle==='anchor'?'#d7a64a':markStyle==='egg'?'#c9b67a':'#9fe6ff';
        const glow=!mark.mine?'#ff9c61':markStyle==='anchor'?'#3d8fc4':markStyle==='egg'?'#a7c75a':'#4ad1ff';
        this.stamp('ring',mark.x,mark.y,1.2,60,4,60,ring,0,.55);
        // 原来用 'disc'（竖立圆柱）画地面光斑，45° 下会变成矩形；改为压扁的球。
        this.stampGlow('round',mark.x,mark.y,1.4,26+pulse*10,2,26+pulse*10,glow,0,.18+pulse*.16);
        if(mark.mine&&markStyle!=='frost')this.decal(markStyle==='anchor'?'anchor':'nest',mark.x,mark.y,56,mark.x*.13,.25+.55*progress);
      }
    }
    for(const w of g.icewalls) {
      if(w.dead)continue;
      const h=Math.max(30,w.hp*.55);
      this.stamp('crown',w.x,w.y,h*.6,w.r*2.4,h*1.6,w.r*2.4,'#bfe8f5',w.x*.37,.85);
      this.stamp('crown',w.x,w.y,h*1.05,w.r*1.5,h*.7,w.r*1.5,'#e8f8ff',w.x*.37+.6,.9);
      this.stamp('ring',w.x,w.y,1,w.r*2.6,3,w.r*2.6,'#d7f4ff',0,.4);
    }
    const mineStyle=this.mineStyle();
    for(const m of g.mines) {
      const armed=m.arm<=0;
      const pulse=armed?.5+.5*Math.sin(g.realT*8+m.x):.25;
      if(mineStyle==='anchor') {
        // 锚雷：黄铜锚印 + 深海蓝雷体 + 触角。
        this.decal('anchor',m.x,m.y,62,m.x*.13,.9);
        this.stamp('drum',m.x,m.y,6,17,10,17,'#22445c');
        this.stamp('round',m.x,m.y,12,12,7,12,'#d7a64a');
        for(let k=0;k<4;k++){const a=k*TAU/4+.4;this.stamp('block',m.x+Math.cos(a)*9,m.y+Math.sin(a)*9,12,6,2,2,'#d7a64a',a);}
        this.mineZone(m.x,m.y,m.r,armed,pulse,'#3d8fc4');
      } else if(mineStyle==='egg') {
        // 蛋雷：蛋巢 + 带斑点的蛋，武装后蛋壳发绿光。
        this.decal('nest',m.x,m.y,54,m.x*.13,.9);
        this.stamp('round',m.x,m.y,9,14,17,12,'#efe6c8');
        this.stamp('round',m.x+3,m.y-2,13,3,3,3,'#8a7a4a');
        this.stamp('round',m.x-3,m.y+1,8,3,3,3,'#8a7a4a');
        this.mineZone(m.x,m.y,m.r,armed,pulse,'#a7c75a');
      } else {
        this.stamp('drum',m.x,m.y,6,16,10,16,'#4d6a78');
        this.mineZone(m.x,m.y,m.r,armed,pulse,'#4ad1ff');
      }
    }
    for(const c of g.containers) {
      if(!visible(c.x,c.y))continue;
      if(c.body) {
        this.corpseDuck(c,1);
        if(g.nearC===c)this.stamp('ring',c.x,c.y,1,c.w+14,4,c.h+14,'#ffdd74');
        continue;
      }
      const h=Math.min(28,c.h*.65);
      // Loot, equipment and containers stay opaque; only their separate ground shadow fades.
      this.actorAlpha = 1;
      const boxStamp = (shape:Shape,x:number,y:number,z:number,w:number,height:number,d:number,color:string,
        angle=0,alpha=1,pitch=0,roll=0) => this.stampLayer(shape,x,y,z,w,height,d,color,3,angle,alpha,pitch,roll);
      this.stamp('round', c.x + 1.5, c.y + 1.8, .5, c.w * 1.17, .6, c.h * 1.13, '#393630', 0, .38);
      this.softShadow(c.x, c.y, c.w * 1.5, c.h * 1.45, .45);
      if(c.type==='treasure_chest') {
        const w = c.w, d = c.h, lift = c.open > 0 ? 1.16 : 0;
        const lidY = c.y - d / 2 + Math.cos(lift) * d / 2;
        const lidZ = h * .71 + Math.sin(lift) * d / 2 + 4;
        boxStamp('block', c.x, c.y, h * .35, w, h * .7, d, '#9a7b57');
        boxStamp('block', c.x, c.y, h * .71, w - 4, 2, d - 4, '#6b5942');
        boxStamp('chestLid', c.x, lidY, lidZ, w, 11, d, '#b58d60', 0, 1, -lift);
        for (const side of [-1, 1]) {
          boxStamp('chestLid', c.x + side * w * .29, lidY, lidZ, 3, 11.8, d + 1, '#e1cfa5', 0, 1, -lift);
          boxStamp('block', c.x + side * w * .29, c.y + d / 2, h * .37, 3, h * .73, 1.8, '#e1cfa5');
        }
        boxStamp('block', c.x, c.y + d / 2, h * .67, 8, 8, 3, '#d9c89d');
        boxStamp('block', c.x, c.y + d / 2 + 2, h * .67, 2, 3, 1, '#5a4b39');
      } else if(c.type==='safe') {
        const front = c.y + c.h / 2;
        boxStamp('block', c.x, c.y, h * .55, c.w, h, c.h, LOOT_BOX_FINISH.trim);
        boxStamp('block', c.x, c.y, h + 1, c.w + 1.5, 3, c.h, '#ab784d');
        boxStamp('block', c.x, front + .5, h * .54, c.w * .85, h * .82, 1.6, '#353f40');
        boxStamp('drum', c.x + c.w * .03, front + 1.8, h * .58, 10, 2, 10, '#9ba7a0', 0, 1, Math.PI / 2);
        boxStamp('drum', c.x + c.w * .03, front + 3, h * .58, 6, 1, 6, '#39474a', 0, 1, Math.PI / 2);
        boxStamp('block', c.x + c.w * .24, front + 1.8, h * .53, 3.3, 9, 2, '#d1a768');
        boxStamp('block', c.x - c.w * .4, front + 1, h * .54, 3.2, h * .51, 2, '#75848a');
        if(g.nearC===c)this.stampGlow('disc',c.x,c.y,1.5,c.w*1.4,4,c.h*1.4,'#9fe6ff',0,.3);
      } else if(c.type==='coin_pile') {
        const piles = [[-.29, .14, 3], [.02, .29, 4], [.31, .08, 2], [-.17, -.22, 2], [.19, -.28, 3], [.02, -.01, 5]];
        for (const [dx, dy, count] of piles) {
          const px = c.x + dx * c.w, py = c.y + dy * c.h;
          const remaining = c.open > 0 ? Math.min(count, 1) : count;
          for (let coin = 0; coin < remaining; coin++) {
            boxStamp('drum', px + coin % 2, py, 1 + coin * 2, 9, 2, 9, coin % 2 ? '#b57921' : '#edb840');
          }
          boxStamp('drum', px, py, remaining * 2 + .2, 7, .8, 7, '#f8d866');
        }
      } else if(c.type==='vending') {
        this.vendingMachine(c.x, c.y, c.w, c.h, 46, 0, 1, true);
      } else if(c.type==='pc'||c.type==='desktop'||c.type==='laptop') {
        if (c.type === 'pc') {
          const front = c.y + c.h * .46;
          boxStamp('block', c.x, c.y, h * .62, c.w * .8, h * 1.15, c.h * .92, '#293238');
          boxStamp('block', c.x, c.y, h * 1.2, c.w * .72, 2, c.h * .82, '#624b3b');
          for (const z of [.31, .43, .55]) boxStamp('block', c.x, front + .3, h * z, c.w * .56, 1.2, .7, '#77848a');
          this.stampGlow('disc', c.x - c.w * .2, front + .8, h * .88, 3.5, 3.5, 3.5, '#6dff9e', 0, .8);
          boxStamp('block', c.x + c.w * .13, front + .5, h * .9, c.w * .24, 1.3, .8, '#d0a274');
          boxStamp('block', c.x, c.y + c.h * .3, h * 1.26, c.w * .35, 1.3, 2, '#d0a274');
        } else if (c.type === 'desktop') {
          const screen = c.y - c.h * .14;
          boxStamp('block', c.x, c.y - c.h * .28, h * .55, c.w * .9, h * .85, c.h * .28, '#253138');
          boxStamp('block', c.x, screen + .65, h * .63, c.w * .75, h * .59, 1.4, '#376474');
          this.stampGlow('disc', c.x, screen + .6, h * .7, c.w * .45, 3.5, 2, '#9fe6ff', 0, .3);
          boxStamp('block', c.x, c.y + c.h * .3, h * .3, c.w * .86, 2.5, c.h * .32, '#5b4738');
          boxStamp('block', c.x, c.y + c.h * .3, h * .36, c.w * .6, 1.4, c.h * .18, '#8a9b9c');
          boxStamp('block', c.x - c.w * .14, screen + 1.4, h * .71, c.w * .25, 1.4, .65, '#91c7c9');
          boxStamp('block', c.x + c.w * .28, c.y + c.h * .39, h * .37, 3, 1, 2, '#d0a274');
        } else {
          boxStamp('block', c.x, c.y + c.h * .16, h * .28, c.w * .95, 2, c.h * .7, '#564639');
          boxStamp('block', c.x, c.y - c.h * .18, h * .42, c.w * .9, 2.2, c.h * .5, '#242a2f', 0, 1, -.55);
          boxStamp('block', c.x, c.y - c.h * .14, h * .52, c.w * .78, 1.6, c.h * .4, '#4a7d90', 0, 1, -.55);
          this.stampGlow('disc', c.x, c.y - c.h * .3, h * .5, c.w * .48, 4, c.h * .2, '#9fe6ff', 0, .3);
          boxStamp('block', c.x, c.y + c.h * .24, h * .34, c.w * .66, 1.2, c.h * .15, '#7d8d92');
          boxStamp('block', c.x, c.y + c.h * .41, h * .35, c.w * .2, 1, 2, '#d0a274');
        }
      } else {
        const { wood, lid, trim, lock } = LOOT_BOX_FINISH;
        const open = c.open > 0;
        const lidY = c.y - (open ? c.h * .36 : 0), lidDepth = c.h * (open ? .35 : 1);
        const fabric = c.type === 'duffel';
        const greenCase = c.type === 'weaponcase';
        // 军械箱回到橄榄绿的绒布箱；其余是暖卡其色毡布 + 奶油缝线 + 金属纽扣。
        const body = greenCase ? '#5c704a' : fabric ? '#8c7356' : wood;
        const lidColor = greenCase ? '#72865b' : fabric ? '#b3835c' : c.type === 'medbox' ? '#be966e' : lid;
        const edge = greenCase ? '#3e5037' : trim;
        const button = c.type === 'toolbox' ? '#cbd0c8' : '#d9c89d';
        boxStamp('block', c.x, c.y, h / 2, c.w, h, c.h, body);
        boxStamp('block', c.x, lidY, h + .85, c.w + 1.5, 2.7, lidDepth + 1.5, edge);
        boxStamp('block', c.x, lidY, h + 2.3, c.w - 4, 1.4, lidDepth - 3, lidColor);
        for (const side of [-1, 1]) {
          boxStamp('block', c.x + side * c.w * .36, c.y, h * .52, 2.5, h * .86, c.h + .2, edge);
          boxStamp('block', c.x + side * c.w * .36, lidY, h + 3.1, 2.5, .9, lidDepth, edge);
        }
        boxStamp('block', c.x, lidY + lidDepth * .3, h + 3.4, Math.min(11, c.w * .28), 1.7, Math.min(7, lidDepth * .32), edge);
        boxStamp('block', c.x, lidY + lidDepth * .3, h + 4.3, Math.min(7, c.w * .19), 1.2, Math.min(4, lidDepth * .22), lock);
        const lidDetail = (u: number, v: number, width: number, depth: number, color: string, raised = 0) =>
          boxStamp('block', c.x + u * c.w, lidY + v * lidDepth, h + 3.1 + raised, width * c.w, .55, depth * lidDepth, color);
        // 箱盖边缘的虚线针脚，取代原来一整条美漫式深色包边。
        const seam = (z: number, color: string) => {
          for (let u = -.34; u <= .35; u += .115)
            boxStamp('block', c.x + u * c.w, c.y + c.h / 2 + .35, h * z, 3.2, 1, .7, color);
        };
        // 四颗金属纽扣：亮扣面 + 深色扣眼。
        for (const side of [-1, 1]) for (const v of [-.27, .27]) {
          boxStamp('drum', c.x + side * c.w * .31, lidY + v * lidDepth, h + 4.2, 3.6, 1.2, 3.6, button);
          boxStamp('drum', c.x + side * c.w * .31, lidY + v * lidDepth, h + 4.9, 1.9, .6, 1.9, edge);
        }
        if (c.type === 'crate') {
          lidDetail(0, -.1, .64, .045, '#d8c49b');
          lidDetail(0, -.31, .63, .06, '#7c6a4f');
          seam(.38, '#e5d5ae');
          boxStamp('block', c.x + c.w * .17, c.y + c.h / 2 + .7, h * .5, c.w * .17, h * .19, .8, '#d9c89d');
        } else if (c.type === 'toolbox') {
          seam(.32, '#cbd0c8');
          seam(.48, '#e0e4dc');
          lidDetail(0, -.16, .38, .11, '#8d9690', .5);
        } else if (c.type === 'weaponcase') {
          lidDetail(0, -.22, .46, .12, '#3e5037');
          lidDetail(-.12, -.22, .095, .12, '#d9c89d', .55);
          lidDetail(.12, -.22, .095, .12, '#d9c89d', .55);
          seam(.44, '#d9c89d');
        } else if (fabric) {
          lidDetail(0, -.16, .62, .055, '#e0bf96');
          lidDetail(.18, .02, .17, .15, '#574239');
          seam(.55, '#c29c78');
        } else if (c.type === 'medbox') {
          lidDetail(0, -.12, .28, .42, '#e4d9c1');
          lidDetail(0, -.12, .18, .09, '#ad5147', .6);
          lidDetail(0, -.12, .065, .28, '#ad5147', .65);
          lidDetail(-.25, .28, .1, .045, '#dfb68b');
        }


      }
      if(g.nearC===c)this.stamp('ring',c.x,c.y,1,c.w+14,4,c.h+14,'#ffdd74');
      this.actorAlpha=1;
    }
    const p=g.player;
    const celebration = g.outcome === 'extract' && !g.endSent ? {
      kind: g.extractCelebration, time: g.endT,
      height: g.activeVehicle ? VEHICLES[g.activeVehicle.kind].height + g.activeVehicle.altitude : 0,
    } : undefined;
    if(g.mode!=='demo' && !p.dead && (!g.activeVehicle || celebration)) {
      // 恢复三名角色的原版配色：小黄亮黄、铁头灰绿重甲、快羽淡蓝。
      const colors = p.character.id==='scout'?['#addee0','#496e73']:p.character.id==='tank'?['#c1c4ae','#58604b']:['#ffd453','#626f4e'];
      const held = p.weapons[p.cur];
      // 毛绒风格不描边
      const angle = celebration ? (celebration.kind === 'salute' ? Math.PI / 3 : Math.PI / 2) : p.aim;
      const armed = !!held && (!celebration || celebration.kind === 'salute');
      if (!g.activeVehicle) this.softShadow(p.x, p.y, p.r * 2.7, p.r * 2.3, .4);
      this.bird(p.x,p.y,p.r,angle,colors[0],colors[1],armed,celebration ? 0 : p.walk,false,false,false,false,undefined,p.character.id,held?.def.id,held?.mods,{
        key:p, vx:celebration ? 0 : p.vx, vy:celebration ? 0 : p.vy, kick:celebration ? 0 : p.kick, hit:celebration ? 0 : p.flash/.08,
        rollP:!celebration && p.rollT>0?1-p.rollT/.3:-1, rollDx:p.rollDx, rollDy:p.rollDy, celebration,
      });
      // 毛绒风格不描边
      if (!g.activeVehicle) this.stamp('ring',p.x,p.y,1,p.r*2.45*1.15,5,p.r*2.45*1.15,'#fce999');
    }
    for(const e of g.enemies) {
      const phase = e.def.encounter?.phases[e.skillPhase];
      const signature = e.special === 'honkWind' && (e.type === 'frostMarshal' || e.type === 'duckKing');
      if (!e.dead && signature && phase && visible(e.x, e.y, phase.range + 100)) {
        this.bossBurstWarning(e, phase.range, phase.windup);
      }
      if (!e.dead && e.def.encounter) this.trackBossCast(e);
      if(e.dead || (g.mode!=='demo' && e.visA<.03) || !visible(e.x,e.y,420))continue;
      const colors=FEATHER_COLORS[e.type];
      this.actorAlpha=g.mode!=='demo'?e.visA:1;
      this.softShadow(e.x, e.y, e.r * (e.def.boss ? 3.4 : 2.8), e.r * (e.def.boss ? 2.9 : 2.4), .42 * this.actorAlpha);
      // 毛绒风格不描边
      // D：受击瞬间的局部顿帧——被打中的角色在画面上停住约 40 ms（逻辑位置照常更新）。
      const hold=this.hitHold.get(e), held=hold&&performance.now()<hold.until;
      this.bird(held?hold.x:e.x,held?hold.y:e.y,e.r,e.aim,colors[0],colors[1],!!e.weapon,held?hold.walk:e.walk,!!e.def.boss,e.type==='chicken',false,false,e.type,undefined,e.weapon?.id,undefined,{
        key:e, vx:e.vx, vy:e.vy, kick:e.kick, hit:e.flash/.09, rollP:-1, rollDx:0, rollDy:0,
        crouch:e.special==='chargeWind'&&phase?Math.max(0,Math.min(1,1-e.specialT/(phase.windup||1))):0,
        phase:e.phase, transform:e.def.boss?this.trackPhase(e):0,
      });
      if (e.burnT > 0) this.stampGlow('ring', e.x, e.y, 3, e.r * 2.8, 3, e.r * 2.8, BURN_COLOR, 0, .85 * this.actorAlpha);
      if (e.radT > 0) this.stampGlow('ring', e.x, e.y, 5, e.r * 3.4, 3, e.r * 3.4, RAD_COLOR, 0, .8 * this.actorAlpha);
      if (e.def.boss && e.phase > 0) {
        // M2：二阶段脚下持续光环 + 上升的余烬。
        const theme = BOSS_THEME[e.type] ?? DEFAULT_THEME;
        const aura = e.type === 'ironGuard' ? '#ff4a3a' : theme.warn;
        const vr = e.r * ACTOR_VISUAL_SCALE_BOSS, pulse = .5 + .5 * Math.sin(this.animT * 4);
        this.stampGlow('ring', e.x, e.y, 2, vr * 3.5 * (1 + .05 * pulse), 6, vr * 3.5 * (1 + .05 * pulse), aura, 0, (.35 + .25 * pulse) * e.visA);
        this.stampGlow('round', e.x, e.y, 1.5, vr * 3.2, 2, vr * 3.2, aura, 0, (.08 + .06 * pulse) * e.visA);
        for (let k = 0; k < 6; k++) {
          const t = (this.animT * .7 + k / 6) % 1, a = k * 1.05 + this.animT * .5;
          this.stampGlow('round', e.x + Math.cos(a) * vr * 1.2, e.y + Math.sin(a) * vr * 1.2, 6 + t * vr * 2.6, 5, 5, 5, aura, 0, (1 - t) * .8 * e.visA);
        }
      }
      // 毛绒风格不描边
      // L3：敌人脚下红色识别环；BOSS 用双环，更粗更醒目。
      if (g.mode !== 'demo') {
        const vr = e.r * (e.def.boss ? ACTOR_VISUAL_SCALE_BOSS : ACTOR_VISUAL_SCALE);
        if (e.def.boss) {
          this.stamp('ring',e.x,e.y,1,vr*2.55,6,vr*2.55,'#e5483a');
          this.stamp('ring',e.x,e.y,1,vr*2.95,6,vr*2.95,'#b8322a');
        } else {
          this.stamp('ring',e.x,e.y,1,vr*2.35,4,vr*2.35,'#e8685a');
        }
      }
      this.actorAlpha=1;
      if (e.special === 'chargeWind' || e.special === 'honkWind' || e.special === 'summonWind') this.bossTelegraph(e, signature);
    }
    this.drawGhosts();
    for (const burst of g.bossBursts) {
      if (!visible(burst.x, burst.y, burst.range + 180)) continue;
      if (burst.kind === 'frost') this.frostBurst(burst);
      else this.coinBurst(burst);
    }
    for (const b of g.bullets) {
      if (visible(b.x, b.y - (b.z ?? 17), 80)) this.drawProjectile(b, g.cam.zoom);
    }
    for (const n of g.grenades) {
      if (n.kind === 'fire') {
        const dx = Math.cos(n.spin) * 6, dy = Math.sin(n.spin) * 6;
        this.stamp('round', n.x, n.y, n.z + 6, 15, 9, 8, '#746238', n.spin);
        this.stamp('block', n.x + dx, n.y + dy, n.z + 6, 6, 4, 4, '#9b8056', n.spin);
        this.stampGlow('flame', n.x + dx * 1.55, n.y + dy * 1.55, n.z + 10,
          5, 8 + Math.sin(this.animT * 25) * 2, 4, '#ffb855', n.spin, .8);
      } else this.stamp('round', n.x, n.y, n.z + 4, 10, 12, 10, n.egg ? '#fff4d2' : '#565b42');
    }
    for (const f of g.fires) if (visible(f.x, f.y, f.r + 75)) this.burningGround(f);
    for(const s of g.smokes)this.stamp('round',s.x,s.y,8,s.r*2,24,s.r*2,'#c5c6b7',0,.38);
    for(const q of g.particles) {
      if(!visible(q.x,q.y))continue;
      const fade = Math.min(1, Math.max(0, q.life/q.max));
      const size=Math.max(1,Math.min(18,q.size)) * Math.min(1,q.life/.1);
      if(q.type===P_RING || q.type===P_DUST || q.type===P_SMOKE) {
        // The color cache extracts RGB. Preserve the source alpha here and fade with age.
        const sourceAlpha = Number(q.color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/)?.[1] ?? 1);
        if (q.type===P_RING) this.stamp('ring',q.x,q.y,1,q.size*2,3,q.size*2,q.color,0,fade*sourceAlpha);
        else this.stamp('round',q.x,q.y,q.z+1,size,size*.45,size,q.color,q.rot,fade*sourceAlpha*(q.type===P_DUST ? .65 : .38));
      }
      else if(q.type===P_FIRE) {
        const height = size * (1.4 + (1 - fade) * .8);
        this.stamp('flame',q.x,q.y,q.z + height / 2,size,height,size*.65,q.color,q.rot,fade*.72);
      } else if(q.type===P_SPARK || q.type===P_MUZZLE) {
        const sparkSize = size * (q.type===P_MUZZLE ? .65 : .86);
        this.stamp('round',q.x,q.y,q.z+2,sparkSize,sparkSize,sparkSize,q.color,q.rot,fade*.8);
      } else this.stamp('crown',q.x,q.y,q.z+1,size,size*.7,size,q.color,q.rot);
    }
    for(const b of this.gunBatches.values()){
      b.mesh.count=b.used; b.mesh.instanceMatrix.needsUpdate=true;
      b.outline.count=b.used; b.outline.instanceMatrix.needsUpdate=true;
    }
    for(const b of this.batches.values()){
      b.mesh.count=b.used; b.mesh.instanceMatrix.needsUpdate=true;
      if(b.mesh.instanceColor)b.mesh.instanceColor.needsUpdate=true;
      if(b.outline){b.outline.count=b.used;b.outline.instanceMatrix.needsUpdate=true;}
    }
    for(const b of this.glowBatches.values()){
      b.mesh.count=b.used; b.mesh.instanceMatrix.needsUpdate=true;
      if(b.mesh.instanceColor)b.mesh.instanceColor.needsUpdate=true;
    }
    if(this.marks){
      this.marks.mesh.count=this.marks.used;
      this.marks.mesh.instanceMatrix.needsUpdate=true;
    }
    if (this.shadowMesh) {
      this.shadowMesh.count = this.shadowUsed;
      this.shadowMesh.instanceMatrix.needsUpdate = true;
      if (this.shadowAlpha) this.shadowAlpha.needsUpdate = true;
    }
    this.endDecals();
    if (this.shake > 0) {
      // 冲击帧抖动：约 0.25 秒衰减，幅度最多 2.5 个世界单位（玩家反馈原先太晃看不清敌人）。
      const amp = 2.5 * this.shake * this.shake, t = this.animT * 61;
      this.camera.position.x += Math.sin(t) * amp; this.camera.position.z += Math.cos(t * 1.3) * amp;
      this.camera.updateMatrixWorld();
      this.shake = Math.max(0, this.shake - this.frameDt / .25);
    }
    this.gl.render(this.scene,this.camera);
    if (this.hurtGlow > .01) {
      // D：受伤时屏幕四周红边，约 0.5 秒淡出（残血时更浓）。画在 3D 画面之上、HUD 画布之下，不碰任何 UI 面板。
      this.hurtMat.uniforms.uAlpha.value = this.hurtGlow;
      const auto = this.gl.autoClear; this.gl.autoClear = false;
      this.gl.render(this.hurtScene, this.hurtCam);
      this.gl.autoClear = auto;
      this.hurtGlow = Math.max(0, this.hurtGlow - this.frameDt / .55);
    }
  }

  /** D：从游戏状态的前后变化推断“命中 / 击杀 / 受伤”，触发表现层反馈。返回 true 表示本帧处于顿帧。 */
  private combatFeedback(g: Game) {
    const now = performance.now(), p = g.player;
    let stop = false;
    if (g.mode !== 'demo') {
      for (const e of this.lastEnemies) {
        if (!e.dead) continue;
        // 被击杀：击退方向取玩家 → 敌人。
        const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (this.ghosts.length > 24) this.ghosts.shift();
        this.ghosts.push({ e, x: e.x, y: e.y, dx: dx / d, dy: dy / d, t: 0, walk: e.walk });
        stop = true;
      }
      for (const e of g.enemies) {
        const hold = this.hitHold.get(e);
        if (e.flash > (hold?.flash ?? 0) + .001) this.hitHold.set(e, { flash: e.flash, until: now + HIT_STOP_MS, x: e.x, y: e.y, walk: e.walk });
        else if (hold) hold.flash = e.flash;
      }
      if (p.hurtT > this.lastHurtT + .001 && !p.dead) { this.hurtGlow = Math.min(.85, .55 + (1 - p.hp / Math.max(1, p.maxHp)) * .3); stop = true; }
    }
    this.lastHurtT = p.hurtT;
    this.lastEnemies.length = 0;
    for (const e of g.enemies) if (!e.dead) this.lastEnemies.push(e);
    for (const ghost of this.ghosts) ghost.t += this.frameDt;
    this.ghosts = this.ghosts.filter(ghost => ghost.t < .62);
    // 击杀和受伤触发全屏顿帧 40 ms；两次之间至少隔 220 ms（被冲锋枪连续命中时最多约 18% 的帧被冻结），避免连杀时画面一卡一卡。
    if (stop && now >= this.hitStopReady) { this.hitStopUntil = now + HIT_STOP_MS; this.hitStopReady = now + 220; }
    return now < this.hitStopUntil;
  }

  private airstrikeOwner(g: Game, v: Vehicle) {
    let owner = this.strikeOwner.get(v);
    if (owner === undefined) {
      owner = '';
      const s = v.airstrike!;
      const hit = (lines: readonly { x1: number; y1: number }[]) => lines.some(l => l.x1 === s.endX && l.y1 === s.endY);
      owner = g.enemies.find(e => hit(e.lines))?.type ?? this.recentLines.find(r => hit(r.lines))?.e.type
        // 兜底：单 BOSS 会派空袭的地图（帝陵等多 BOSS 地图靠上面的航线匹配）。
        ?? ({ foundry: 'foundryBoss', outpost: 'ironGuard', hatchery: 'broodQueen' } as Record<string, string>)[this.mapId] ?? '';
      this.strikeOwner.set(v, owner);
    }
    return owner;
  }

  /** 空袭载具：赤炉工厂——四旋翼熔渣吊桶无人机（判定、航线、伤害仍是原空袭）。 */
  private slagDrone(v: Vehicle) {
    const z = v.altitude, h = v.heading, c = Math.cos(h), s = Math.sin(h), t = this.animT;
    const at = (f: number, d: number) => [v.x + c * f - s * d, v.y + s * f + c * d] as const;
    this.stamp('round', v.x + 8, v.y + 10, .3, 70, 1, 70, '#1b1d17', 0, .3);
    // 机身与十字机臂
    this.stamp('block', v.x, v.y, z + 10, 34, 10, 30, '#3d3732', h);
    this.stamp('block', v.x, v.y, z + 16, 22, 5, 20, '#e0a020', h);
    for (const a of [Math.PI / 4, -Math.PI / 4]) this.stamp('block', v.x, v.y, z + 12, 84, 4, 6, '#2b2724', h + a);
    for (const [f, d] of [[30, 30], [30, -30], [-30, 30], [-30, -30]]) {
      const [x, y] = at(f, d);
      this.stamp('drum', x, y, z + 15, 10, 8, 10, '#2b2724', 0);
      this.stamp('drum', x, y, z + 19, 34, 1.5, 34, '#8a8278', 0, .45);
      this.stampGlow('round', x, y, z + 20, 30, 2, 30, '#d8d0c4', t * 40, .18);
    }
    const [ex, ey] = at(18, 0);
    this.stampGlow('round', ex, ey, z + 12, 7, 6, 7, '#ff3a2a', 0, .6 + .4 * Math.sin(t * 12));
    // 吊链 + 熔渣桶
    for (const d of [-9, 9]) { const [x, y] = at(0, d); this.stamp('block', x, y, z - 6, 2, 26, 2, '#4a443e', h); }
    this.stamp('drum', v.x, v.y, z - 30, 34, 22, 34, '#6a4430', 0);
    this.stamp('drum', v.x, v.y, z - 18, 38, 3, 38, '#3a2a20', 0);
    this.stamp('drum', v.x, v.y, z - 17, 28, 2, 28, '#ff7a2a', 0);
    this.stampGlow('round', v.x, v.y, z - 15, 34, 10, 34, '#ffd27a', 0, .55 + .2 * Math.sin(t * 7));
    for (let k = 0; k < 3; k++) {
      const drop = (t * 1.8 + k / 3) % 1, [x, y] = at(-6 + k * 6, k * 5 - 5);
      this.stamp('round', x, y, z - 42 - drop * (z - 50), 7, 10, 7, '#ff9a3a', 0, 1 - drop * .5);
    }
  }

  /** 空袭载具：铁壁统领——双涵道装甲运输艇，机头挂转管机枪（判定、航线、伤害仍是原空袭）。 */
  private armoredTransport(v: Vehicle) {
    const z = v.altitude, h = v.heading, c = Math.cos(h), s = Math.sin(h), t = this.animT;
    const at = (f: number, d: number) => [v.x + c * f - s * d, v.y + s * f + c * d] as const;
    this.stamp('round', v.x + 8, v.y + 10, .3, 100, 1, 64, '#1b1d17', h, .25);
    // 船形装甲舱：主舱 + 楔形机头 + 侧裙装甲 + 顶部舱盖
    this.stamp('block', v.x, v.y, z + 6, 86, 26, 40, '#6d747a', h);
    const [nx, ny] = at(50, 0);
    this.stamp('block', nx, ny, z + 2, 22, 18, 32, '#5f666c', h, 1, -.35);
    for (const d of [-22, 22]) { const [x, y] = at(-4, d); this.stamp('block', x, y, z + 2, 78, 18, 6, '#545b61', h); }
    const [cx, cy] = at(26, 0);
    this.stamp('block', cx, cy, z + 20, 18, 6, 26, '#22282c', h);
    this.stamp('block', v.x - 10 * c, v.y - 10 * s, z + 20, 40, 4, 30, '#7d858b', h);
    this.stamp('block', v.x, v.y, z + 20.5, 60, 2, 4, '#ff6a4a', h);
    // 双涵道风扇
    for (const d of [-36, 36]) {
      const [x, y] = at(-8, d);
      this.stamp('drum', x, y, z + 8, 40, 12, 40, '#4a5056', 0);
      this.stamp('drum', x, y, z + 14.5, 32, 1.5, 32, '#2a2f33', 0);
      this.stampGlow('round', x, y, z + 15, 28, 2, 28, '#cfd6dc', t * 50, .22);
    }
    // 尾翼
    const [tx, ty] = at(-46, 0);
    this.stamp('block', tx, ty, z + 18, 14, 22, 4, '#5f666c', h);
    this.stamp('block', tx, ty, z + 10, 10, 4, 46, '#5f666c', h);
    // 机头下转管机枪 + 枪口闪烁
    const [gx, gy] = at(58, 0);
    this.stamp('block', gx, gy, z - 8, 30, 6, 6, '#2b2f33', h);
    const [mx, my] = at(74, 0);
    if (v.airstrike?.skill === 'strafe') this.stampGlow('round', mx, my, z - 8, 18, 14, 18, '#ffc35a', 0, .5 + .5 * Math.sin(t * 40));
    for (const d of [-20, 20]) { const [x, y] = at(-40, d); this.stampGlow('round', x, y, z + 12, 7, 6, 7, '#ff4a3a', 0, .5 + .5 * Math.sin(t * 9 + d)); }
  }

  /** D：击杀残影——被击退约 50 单位并以脚为支点向后倒下，0.35 秒后淡出。 */
  private drawGhosts() {
    for (const ghost of this.ghosts) {
      const e = ghost.e, boss = !!e.def.boss, k = Math.min(1, ghost.t / .22);
      const push = (boss ? 18 : 54) * (1 - (1 - k) * (1 - k));
      const colors = FEATHER_COLORS[e.type];
      this.actorAlpha = Math.max(0, Math.min(1, 1 - (ghost.t - .35) / .27));
      if (this.actorAlpha <= .02) continue;
      this.bird(ghost.x + ghost.dx * push, ghost.y + ghost.dy * push, e.r, e.aim, colors[0], colors[1], !!e.weapon, ghost.walk, boss, e.type === 'chicken', false, false, e.type, undefined, e.weapon?.id, undefined, {
        key: e, vx: 0, vy: 0, kick: 0, hit: Math.max(0, 1 - ghost.t / .16), rollP: -1, rollDx: ghost.dx, rollDy: ghost.dy,
        fall: Math.min(1, ghost.t / .3), phase: e.phase,
      });
      this.actorAlpha = 1;
    }
  }

  dispose() {
    this.removeTerrain();
    for(const b of this.batches.values()){b.mesh.dispose();b.outline?.dispose();}
    for(const b of this.gunBatches.values()){b.mesh.dispose();b.outline.dispose();}
    for(const b of this.glowBatches.values())b.mesh.dispose();
    this.gunMat.gradientMap?.dispose(); this.gunMat.dispose();
    for(const shape of Object.values(this.shapes))shape.dispose();
    for(const material of this.translucent.values())material.dispose();
    for (const material of this.blockMaterials.values()) material.dispose();
    for (const materials of [this.feltPlainMaterials, this.feltSeamMaterials, this.furMaterials]) {
      for (const material of materials.values()) material.dispose();
    }
    this.pileTexture.dispose();
    this.furBrush.dispose();
    this.outlineMaterial.dispose(); this.celGradient.dispose();
    for(const material of this.glowOpacities.values())material.dispose();
    this.glowMaterial.dispose();
    this.material.dispose(); this.gl.dispose();
  }
}

