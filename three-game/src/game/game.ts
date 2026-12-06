import { WEAPON_CACHE_LOOT } from './warehouse';
import {
  ARMORS, CHILL_WEAPONS, CONTAINER_DEFS, ENEMIES, EXPLOSIVE_WEAPONS, EXTRACT_TIME, ITEM_BANDAGE, ITEM_FIRE, ITEM_FLASH, ITEM_GRENADE, ITEM_MEDKIT, ITEM_SMOKE, VENDING_LOOT,
  BOSS_CRIT_CAP, BOSS_STATUS_MULT, BURN_COLOR, LOOT_DAMAGE_CAP, RAD_COLOR, RAD_SHOT_MULT, WEAPON_HIT_EFFECTS,
  EMPTY_LOADOUT, LOADOUTS, findLoadout, LOOT, LOOT_BY_RARITY, RAID_TIME, RARITY_COLORS, RARITY_NAMES, SEARCH_TIME, SHOTGUN_CLOSE_BONUS, SHOTGUN_CLOSE_RANGE, SHOTGUN_FAR_FALLOFF, SHOTGUN_FAR_RANGE, THROWABLE_IDS, THROWABLES, WEAPONS, armorById, characterArmor, characterMoveSpeed, characterWeaponBonus, fmtMoney, getCharacter, lootShotDamage, weaponCategory, weaponCritical, weaponItem, weaponPassive, weaponProjectile,
  QUAKE_STEPS, SKILL_BASE, type BossSkillKind, type CharacterDef, type CharacterId, type CharacterUpgrades, type EnemyDef, type EnemyType, type ItemDef, type Loadout, type ThrowableId, type WeaponDef, type WeaponHitEffects,
} from './data';
import { buildTrainingMap, getRaidMap, F_BULLET, F_MOVE, F_SIGHT, F_VEHICLE_BANK, type GameMap, type RaidMapId, type Solid } from './map';
import { isCivilianVehicle, isMainBattleTank, tankPartAt, vehicleRamDamage, VEHICLES, type RangeDrone, type Vehicle, type VehicleFragment, type VehicleSpot } from './vehicles';
import { Grid, Nav, segCircle, type Hit } from './physics';
import type { Sfx } from './audio';
import type { Input } from './input';
import { PROJECTILE_CORE, PROJECTILE_EDGE, type ProjectileVisual } from './projectiles';
import {
  WAREHOUSE_KIT, armorCombatStats, armorModsOf, gearDef, gearMods, modWeapon, normalizeConsumables, normalizeSupplies,
  raidGearItems, warehouseLoadout, type ConsumableLoadout, type GearItem, type RaidGear, type TuneType,
} from './warehouse';

export const TAU = Math.PI * 2;
export const EXTRACT_CELEBRATION_TIME = 1.5;
export const CELEBRATION_SHOTS = [.48, .79] as const;
const UNARMED_CELEBRATIONS = ['cheer', 'spin'] as const;
const ARMED_CELEBRATIONS = [...UNARMED_CELEBRATIONS, 'salute'] as const;
type ExtractCelebration = typeof ARMED_CELEBRATIONS[number];
export const P_SPARK = 0, P_FEATHER = 1, P_SMOKE = 2, P_FIRE = 3, P_DEBRIS = 4, P_CASING = 5, P_RING = 6, P_DUST = 7, P_STAR = 8, P_MUZZLE = 9;
/** Airbase bosses stage these through the shared telegraph → resolve pipeline. */
const AIRBASE_SKILLS = new Set<BossSkillKind>(['strafe', 'napalm', 'scan', 'icewall', 'mines', 'anchorRing', 'slagRain', 'sporeSplit', 'iceBox', 'gunRun']);
const RAM_HIT_COOLDOWN = .65;
const RAM_MIN_SPEED = 30;

export interface WeaponInst { def: WeaponDef; ammo: number; reloadT: number; cd: number; mods?: readonly TuneType[] }
export interface LootItem { def: ItemDef; revealed: boolean; taken: boolean; at: number; storedWeapon?: WeaponInst }
export interface Container {
  id: number; type: string; name: string; x: number; y: number; w: number; h: number;
  items: LootItem[]; revealed: number; body: boolean; etype?: EnemyType; angle: number; open: number; shake: number;
}
export interface Player {
  character: CharacterDef;
  x: number; y: number; vx: number; vy: number; kvx: number; kvy: number; r: number; aim: number;
  hp: number; maxHp: number; armor: number; armorMax: number;
  armorRegen: number; armorAbsorb: number; armorAegis: number; armorInvuln: number; armorAegisCd: number; noHitT: number;
  weapons: (WeaponInst | null)[]; cur: number;
  rollT: number; rollCd: number; rollDx: number; rollDy: number; rollCdMax: number; speedMul: number;
  healT: number; healDur: number; healType: 'bandage' | 'medkit' | null;
  bandages: number; medkits: number;
  throwables: Record<ThrowableId, number>; selectedThrowable: ThrowableId;
  backpack: LootItem[]; capacity: number;
  walk: number; hurtT: number; dead: boolean; bloom: number; stepAcc: number; kick: number; flash: number; chillT: number;
}
export type EState = 'idle' | 'react' | 'engage' | 'hunt' | 'search';
export interface Enemy {
  id: number; type: EnemyType; def: EnemyDef; x: number; y: number; vx: number; vy: number; kvx: number; kvy: number; r: number;
  hp: number; maxHp: number; armor: number; armorMax: number; aim: number;
  state: EState; homeX: number; homeY: number; tx: number; ty: number;
  weapon: WeaponDef | null; ammo: number; reloadT: number; cd: number; burst: number; burstPause: number;
  losT: number; los: boolean; canSee: boolean; vis: boolean; visA: number; lastX: number; lastY: number; lostT: number; huntT: number;
  strafe: number; strafeT: number; reactT: number; alertT: number; qT: number; flash: number; walk: number; atkCd: number;
  special: string | null; specialT: number; cdx: number; cdy: number; honkCd: number; chargeCd: number; nadeCd: number; wanderT: number;
  phase: 0 | 1; skillPhase: 0 | 1; castCount: number; castSkill: BossSkillKind | null; echo?: number;
  /** Telegraphs staged during the 'newWind' cast (airbase bosses). */
  lines: BossLine[]; marks: BossMark[]; scanA: number; scanR: number;
  dead: boolean; kick: number; hurtT: number; chillT: number; suppressT: number; stunT: number;
  burnT: number; radT: number; burnHit?: Bullet; radHit?: Bullet;
}
export interface Bullet extends ProjectileVisual { ox: number; oy: number; dmg: number; life: number; from: 0 | 1; pierce: number; hitIds?: number[]; src: Enemy | null; crit: boolean; chill?: boolean; effects?: WeaponHitEffects; bossCritCap?: boolean; explosive?: boolean; blastR?: number; blastDmg?: number; antiArmor?: number; shotgun?: boolean; closeDamage?: number; suppress?: boolean; combo?: string; vz?: number; antiAir?: boolean; vehicle?: Vehicle }
interface VehicleBomb { x: number; y: number; z: number; vx: number; vy: number; napalm?: { damage: number; duration: number } }
export interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; color: string; type: number; rot: number; vr: number; drag: number; grow: number }
export interface FText { x: number; y: number; text: string; color: string; life: number; max: number; size: number; vy: number; owner?: object; sum?: number }
export interface Grenade { x: number; y: number; z: number; vx: number; vy: number; vz: number; fuse: number; spin: number; kind: ThrowableId; egg?: boolean }
export interface Smoke { x: number; y: number; r: number; t: number; dur: number; pulse: number }
type KillSource = Bullet | Grenade;
export interface FireZone { throwable?: Grenade; x: number; y: number; r: number; t: number; dur: number; tick: number; hostile?: boolean }
export interface BossBurst {
  kind: 'frost' | 'coins';
  x: number; y: number; range: number; age: number; duration: number;
}
export interface Light { x: number; y: number; r: number; color: string; life: number; max: number }
export interface Decal { x: number; y: number; r: number; rot: number }
export interface Beam { x: number; y: number; color: string; life: number; max: number }
/** 冰霜雷达官的可击碎冰墙：按圆碰撞处理，寿命到期或被打穿后碎裂。 */
export interface Icewall extends Solid { life: number }
export interface BossMine { x: number; y: number; t: number; arm: number; r: number; label?: string }
export interface BossLine { x0: number; y0: number; x1: number; y1: number; w: number }
export interface BossMark { x: number; y: number; mine?: boolean }
export interface Msg { text: string; color: string; t: number }
export interface Banner { text: string; sub: string; color: string; t: number; dur: number }
export interface CombatBanner {
  kind: 'source' | 'streak' | 'boss' | 'vehicle';
  text: string;
  sub: string;
  points: number;
  t: number;
  dur: number;
}
export interface ExtractZone { id: string; name: string; x: number; y: number; r: number }
export type Outcome = 'extract' | 'dead' | 'mia';
export interface ResultItem { name: string; icon: string; rarity: number; value: number }
export interface RaidResult {
  mode: 'raid' | 'range';
  training: boolean; mapId: RaidMapId; characterId: CharacterId; outcome: Outcome; items: ResultItem[]; value: number; killScore: number; kills: number; killsBy: Record<string, number>;
  time: number; score: number; kit: string; kitCost: number; best: ResultItem | null;
  cashValue: number; foundGear: GearItem[]; usedGear: GearItem[];
  foundSupplies: ConsumableLoadout; usedSupplies: ConsumableLoadout;
  extraction: { healthRatio: number; kills: number; bossKills: number } | null;
  startedWithoutGear: boolean;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const randInt = (a: number, b: number) => Math.floor(a + Math.random() * (b - a + 1));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const asLoot = (def: ItemDef): LootItem => ({ def, revealed: true, taken: true, at: 0 });

export const angDiff = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const turnToward = (a: number, b: number, maxStep: number) => {
  const d = angDiff(a, b);
  return a + clamp(d, -maxStep, maxStep);
};
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.4;
function pickIndex(w: number[]): number {
  let s = 0;
  for (const x of w) s += x;
  let r = Math.random() * s;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
  return w.length - 1;
}
function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const FEATHER_COLORS: Record<EnemyType, string[]> = {
  bandit: ['#a3abb0', '#2f7d4f', '#ffffff', '#8d969c'],
  elite: ['#3a3f45', '#23272b', '#5a6068'],
  armored: ['#827887', '#b898a3', '#534653'],
  lookout: ['#d6b681', '#a37249', '#f5db9e'],
  shield: ['#8a99a8', '#5b7590', '#a8c8e8'],
  hen: ['#a2592a', '#c9752f', '#e19a2c', '#d18939'],
  chicken: ['#ffffff', '#f3ead8', '#e23b3b'],
  goose: ['#d9d8cc', '#b5b7a8', '#ff8a1e', '#b5b7a8'],
  harborBoss: ['#9ec9d4', '#366575', '#ffb563', '#e2f3ee'],
  foundryBoss: ['#cab0a3', '#684836', '#ff9b3d', '#ed7149'],
  broodQueen: ['#f5f3d8', '#b7cf7e', '#ffd86b', '#8ba55a'],
  frostMarshal: ['#d9f3ff', '#7fb9d8', '#e8fbff', '#5b93b5'],
  ironGuard: ['#1b1518', '#4a1014', '#0f0c0e', '#b42024'],
  duckKing: ['#ffe9a8', '#d4a12e', '#fff6d8', '#b56cff'],
  flameAce: ['#3a3a3c', '#ff8a3c', '#e8e2d4', '#7a2a12'],
  radarWarden: ['#e8f4f8', '#9cc6d8', '#4ad1ff', '#2f5f78'],
};

export class Game {
  map: GameMap;
  grid: Grid;
  nav: Nav;
  sfx: Sfx;
  input: Input;
  /** Converts a canvas position in CSS pixels into simulation coordinates. */
  groundFromScreen?: (sx: number, sy: number) => { x: number; y: number };
  mode: 'demo' | 'raid' | 'range' = 'demo';
  t = 0;
  realT = 0;
  hitstop = 0;
  slowT = 0;
  slowScale = 1;
  player!: Player;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  particles: Particle[] = [];
  bossBursts: BossBurst[] = [];
  vehicles: Vehicle[] = [];
  activeVehicle: Vehicle | null = null;
  private readonly ramReadyAt = new WeakMap<Enemy, number>();
  nearVehicle: Vehicle | null = null;
  rangeHits = 0;
  private rangeDefenseCd = 0;
  rangeDrones: RangeDrone[] = [];
  rangeBombs: VehicleBomb[] = [];
  texts: FText[] = [];
  containers: Container[] = [];
  grenades: Grenade[] = [];
  smokes: Smoke[] = [];
  fires: FireZone[] = [];
  lights: Light[] = [];
  decals: Decal[] = [];
  beams: Beam[] = [];
  msgs: Msg[] = [];
  banner: Banner | null = null;
  private sourceKills = new Map<KillSource, number>();
  private combatBanners: CombatBanner[] = [];
  get combatBanner() { return this.combatBanners[0]; }
  /** 大尺度击杀横幅：只承载高价值事件（多杀/首领/载具），与顶部小条互斥。 */
  killBanner: CombatBanner | null = null;
  dmgInds: { ang: number; t: number }[] = [];
  extracts: ExtractZone[] = [];
  exZone: ExtractZone | null = null;
  exProg = 0;
  exWaves = new Set<string>();
  cam = { x: 1600, y: 1200, zoom: 1, base: 1, trauma: 0, punch: 0, kx: 0, ky: 0, sx: 0, sy: 0, endZoom: 1, wpnZoom: 1 };
  hitmark = { t: 0, kill: false };
  search: { c: Container; t: number; tick: number } | null = null;
  nearC: Container | null = null;
  stats = { kills: 0, killScore: 0, killsBy: {} as Record<string, number>, shots: 0, hits: 0 };
  waveT = 50;
  navT = 0;
  nextId = 1;
  kit: Loadout = LOADOUTS[0];
  private warehouseGear?: RaidGear;
  boss: Enemy | null = null;
  gauntletStage = 0;
  private gauntletBossIds = new Set<number>();
  private blockedAirbaseExits: ExtractZone[] = [];
  private armorSupportCd = 0;
  bossSeen = false;
  private engagedBossIds = new Set<number>();
  zoneName = '';
  zoneT = 0;
  tutorialT = 0;
  tutorialStage = 0;
  tutorialKills = 0; // bandits eliminated in the current tutorial wave
  tutorialWaveSpawned = false;
  training = false;
  bagOpen = false;
  mapId: RaidMapId = 'island';
  get timeLimit() { return this.training ? 150 : this.map.raidTime ?? RAID_TIME; }
  booms: { x: number; y: number; t: number; r: number; dmg: number; hostile?: boolean; playerCredit?: boolean; bullet?: Bullet }[] = [];
  mines: BossMine[] = [];
  icewalls: Icewall[] = [];
  flash = { t: 0, color: '255,255,255' };
  ended = false;
  endT = 0;
  extractCelebration: ExtractCelebration = 'cheer';
  endSent = false;
  outcome: Outcome | null = null;
  warned60 = false;
  dodgeT = 0;
  bufRoll = 0;
  bufHeal = 0;
  bufNade = 0;
  streak = 0;
  lastKillT = -10;
  aimDist = 200;
  maxParticles = 700;
  viewW = 1280;
  viewH = 720;
  barrels: Solid[];
  onGameOver: (r: RaidResult) => void = () => {};
  private extractionResult: RaidResult['extraction'] = null;
  private hit: Hit = { t: 0, s: null, nx: 0, ny: 0 };
  private mv = { x: 0, y: 0 };
  private fd = { x: 0, y: 0 };
  private dv = { x: 0, y: 0 };

  constructor(sfx: Sfx, input: Input) {
    this.sfx = sfx;
    this.input = input;
    input.onBagDrop = (i) => this.dropFromBag(i);
    input.onBagDropLowest = () => this.dropLowestValue();
    input.onBagClose = () => { this.bagOpen = false; };
    this.map = getRaidMap('island').build();
    this.grid = new Grid(this.map.w, this.map.h, this.map.solids);
    this.nav = new Nav(this.map.w, this.map.h, this.grid);
    this.barrels = this.map.solids.filter((s) => s.kind === 'barrel');
    this.startDemo();
  }

  // ---------------------------------------------------------------- setup
  private selectMap(training: boolean, mapId: RaidMapId, rebuild = false) {
    if (!rebuild && training === this.training && mapId === this.mapId) return;
    this.training = training;
    this.mapId = mapId;
    this.map = training ? buildTrainingMap() : getRaidMap(mapId).build();
    this.grid = new Grid(this.map.w, this.map.h, this.map.solids);
    this.nav = new Nav(this.map.w, this.map.h, this.grid);
    this.barrels = this.map.solids.filter((s) => s.kind === 'barrel');
  }

  private resetWorld() {
    this.warehouseGear = undefined;
    this.extractionResult = null;
    this.bagOpen = false;
    this.input.bagOpen = false;
    this.input.interactVisible = false;
    this.dodgeT = 0; this.bufRoll = 0; this.bufHeal = 0; this.bufNade = 0;
    this.t = 0;
    this.gauntletStage = 0;
    this.gauntletBossIds.clear();
    this.blockedAirbaseExits = [];
    this.armorSupportCd = 2.5;
    const openedGates = this.map.solids.filter(solid => solid.kind === 'raid_gate' && solid.dead);
    for (const gate of openedGates) gate.dead = false;
    if (openedGates.length) this.nav = new Nav(this.map.w, this.map.h, this.grid);
    this.enemies = []; this.bullets = []; this.particles = []; this.texts = []; this.containers = [];
    this.bossBursts.length = 0;
    this.vehicles = [];
    for (const spot of this.map.vehicleSpots ?? []) {
      if (spot.guardStage === undefined) this.spawnVehicle(spot, spot.approach ? 105 : undefined);
    }
    this.activeVehicle = null;
    this.nearVehicle = null;
    this.rangeHits = 0;
    this.rangeDefenseCd = 0;
    this.rangeDrones = [];
    this.rangeBombs = [];
    this.grenades = []; this.smokes = []; this.fires = []; this.lights = []; this.decals = []; this.beams = []; this.msgs = []; this.dmgInds = []; this.booms = [];
    this.mines = []; this.icewalls = [];
    this.banner = null; this.exZone = null; this.exProg = 0; this.exWaves.clear(); this.search = null; this.nearC = null;
    this.sourceKills.clear();
    this.combatBanners.length = 0;
    this.killBanner = null;
    this.stats = { kills: 0, killScore: 0, killsBy: {}, shots: 0, hits: 0 };
    this.tutorialStage = 0; this.tutorialKills = 0; this.tutorialWaveSpawned = false;
    this.boss = null; this.bossSeen = false; this.engagedBossIds.clear(); this.ended = false; this.streak = 0; this.lastKillT = -10; this.endT = 0; this.endSent = false; this.outcome = null;
    this.warned60 = false; this.hitstop = 0; this.slowT = 0; this.zoneName = ''; this.zoneT = 0;
    this.cam.trauma = 0; this.cam.punch = 0; this.cam.kx = 0; this.cam.ky = 0; this.cam.endZoom = 1; this.cam.wpnZoom = 1;
    for (const b of this.barrels) { b.dead = false; b.hp = 20; }
    let tContainer = 0;
    for (const spot of this.map.containers) {
      const d = CONTAINER_DEFS[spot.type];
      // Training: crate 0 teaches weapon pickup, crate 1 teaches supply pickup.
      let items: LootItem[];
      if (this.training) {
        items = tContainer++ === 0
          ? [{ def: weaponItem('smg'), revealed: false, taken: false, at: 0 }]
          : [{ def: LOOT.find((item) => item.id === 'battery')!, revealed: false, taken: false, at: 0 }];
      } else if (spot.fixedItem) {
        const fixed = WEAPONS[spot.fixedItem]
          ? (WEAPONS[spot.fixedItem].rarity < 5 ? weaponItem(spot.fixedItem) : undefined)
          : LOOT.find((item) => item.id === spot.fixedItem);
        items = fixed
          ? [{ def: fixed, revealed: false, taken: false, at: 0 }, ...this.rollItems(spot.type)]
          : this.rollItems(spot.type);
      } else items = this.rollItems(spot.type);
      this.containers.push({ id: this.nextId++, type: spot.type, name: d.name, x: spot.x, y: spot.y, w: d.w, h: d.h, items, revealed: 0, body: false, angle: 0, open: 0, shake: 0 });
    }
  }

  private makeWeapon(id: string): WeaponInst {
    const def = WEAPONS[id];
    return { def, ammo: def.mag, reloadT: 0, cd: 0 };
  }

  private tuneStartingWeapon(player: Player, gear?: GearItem) {
    const weapon = player.weapons[player.cur];
    const mods = gearMods(gear);
    if (!weapon || !mods.length) return;
    weapon.def = modWeapon(weapon.def, mods);
    weapon.ammo = weapon.def.mag;
    weapon.mods = mods;
  }

  private upgrades: CharacterUpgrades = { capacity: 0, rollCd: 0, speed: 0 };

  private makePlayer(x: number, y: number, kit: Loadout, character = getCharacter(), armorTune = armorCombatStats([])): Player {
    const unarmed = kit.id === EMPTY_LOADOUT.id;
    const armor = unarmed ? 0 : characterArmor(character, kit.armor);
    const u = this.upgrades;
    return {
      character, x, y, vx: 0, vy: 0, kvx: 0, kvy: 0, r: 15, aim: 0, hp: 120, maxHp: 120, armor, armorMax: armor,
      armorRegen: armorTune.regen, armorAbsorb: armorTune.absorb, armorAegis: armorTune.aegis, armorInvuln: 0, armorAegisCd: 0, noHitT: 0,
      weapons: [kit.primary ? this.makeWeapon(kit.primary) : null, unarmed ? null : this.makeWeapon('pistol')], cur: kit.primary || unarmed ? 0 : 1,
      rollT: 0, rollCd: 0, rollDx: 0, rollDy: 0, rollCdMax: Math.max(0.37, 0.72 - u.rollCd * 0.07), speedMul: 1 + u.speed * 0.06,
      healT: 0, healDur: 0, healType: null,
      bandages: kit.bandages, medkits: kit.medkits,
      throwables: {
        grenade: kit.throwables.grenade ?? 0, smoke: kit.throwables.smoke ?? 0,
        flash: kit.throwables.flash ?? 0, fire: kit.throwables.fire ?? 0,
      },
      selectedThrowable: THROWABLE_IDS.find((id) => (kit.throwables[id] ?? 0) > 0) ?? 'grenade',
      backpack: [], capacity: 20 + u.capacity * 4,
      walk: 0, hurtT: 0, dead: false, bloom: 0, stepAcc: 0, kick: 0, flash: 0, chillT: 0,
    };
  }

  startDemo() {
    this.selectMap(false, 'island');
    this.mode = 'demo';
    this.resetWorld();
    this.player = this.makePlayer(-500, -500, LOADOUTS[0]);
    this.player.dead = true;
    for (const s of this.map.enemySpots) {
      if (s.type === 'chicken') this.spawnPack(s.x, s.y, s.n);
      else this.spawnEnemy(s.type, s.x, s.y, 'idle');
    }
    this.extracts = this.map.extractions.map((e) => ({ ...e }));
  }

  startRange(characterId?: CharacterId, gear?: GearItem) {
    this.upgrades = { capacity: 0, rollCd: 0, speed: 0 };
    this.selectMap(false, 'vehicleRange', true);
    this.mode = 'range';
    this.resetWorld();
    this.kit = { ...LOADOUTS[1], id: 'range', name: '靶场配装', cost: 0,
      primary: (gear && gearDef(gear.id)?.weapon) ?? LOADOUTS[1].primary };
    const spawn = this.map.spawns[0];
    const p = this.makePlayer(spawn.x, spawn.y, this.kit, getCharacter(characterId));
    this.tuneStartingWeapon(p, gear);
    this.player = p;
    p.aim = -Math.PI / 2;
    this.extracts = [];
    this.hitmark.t = 0;
    this.flash.t = 0;
    this.rangeDrones = Array.from({ length: 3 }, (_, i) => ({ x: 2090 + 160 * i, y: 760, heading: 0, altitude: 102, reset: 0 }));
    this.nav.compute(p.x, p.y);
    this.navT = 0.3;
    this.cam.x = p.x;
    this.cam.y = p.y;
    this.msg('靶场就绪 · 靠近载具按 E 进入', '#ffd23f');
    this.sfx.play('deploy');
  }

  addRangeEnemies() {
    if (this.mode !== 'range' || this.ended) return;
    const pack: EnemyType[] = ['bandit', 'elite', 'chicken'];
    const live = this.enemies.filter((enemy) => !enemy.dead);
    if (live.length + pack.length > 24) {
      this.msg('靶场敌人已满', '#ffd23f');
      return;
    }
    this.enemies = live;
    const p = this.player;
    const positions = [];
    for (let i = 0; i < 24 && positions.length < pack.length; i++) {
      const angle = p.aim + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12;
      const radius = i < 12 ? 270 : 360;
      const x = p.x + Math.cos(angle) * radius;
      const y = p.y + Math.sin(angle) * radius;
      if (x < 60 || y < 60 || x > this.map.w - 60 || y > this.map.h - 60 || !this.nav.isOpen(x, y)) continue;
      if ([...live, ...positions, ...this.vehicles].some((entity) => Math.hypot(x - entity.x, y - entity.y) < 78)) continue;
      positions.push({ x, y });
    }
    positions.forEach(({ x, y }, i) => this.spawnHunter(pack[i], x, y));
    this.msg(positions.length ? `已增加 ${positions.length} 名敌人` : '附近没有空位，移动后再试', '#ffd23f');
  }

  startRaid(kitId: string, training = false, mapId: RaidMapId = 'island', characterId?: CharacterId, gear?: RaidGear, upgrades?: CharacterUpgrades) {
    if (!training && mapId === 'vehicleRange') { this.startRange(characterId, gear?.weapon); return; }
    this.upgrades = upgrades ?? { capacity: 0, rollCd: 0, speed: 0 };
    this.selectMap(training, training ? 'island' : mapId);
    this.mode = 'raid';
    this.resetWorld();
    const customGear = !training && kitId === WAREHOUSE_KIT ? gear : undefined;
    // The browser passes gear even for presets. Other shells can still use the original loot rules.
    this.warehouseGear = !training && gear ? customGear ?? {} : undefined;
    const kit = training ? LOADOUTS[0] : customGear ? warehouseLoadout(customGear)
      : kitId === EMPTY_LOADOUT.id ? EMPTY_LOADOUT : findLoadout(kitId) ?? LOADOUTS[0];
    this.kit = kit;
    const sp = this.map.spawns[Math.floor(Math.random() * this.map.spawns.length)];
    const tunedArmor = this.warehouseGear?.armor;
    const armorTune = armorCombatStats(tunedArmor ? armorModsOf(tunedArmor) : []);
    const p = this.makePlayer(sp.x, sp.y, kit, getCharacter(characterId), armorTune);
    this.tuneStartingWeapon(p, this.warehouseGear?.weapon);
    this.player = p;
    p.aim = Math.atan2(this.map.h / 2 - sp.y, this.map.w / 2 - sp.x);
    const startingVehicle = this.vehicles.find(v => v.startsOccupied);
    if (startingVehicle) this.enterVehicle(startingVehicle);
    if (training) {
      this.extracts = this.map.extractions.map((e) => ({ ...e }));
      // Starter chickens block the path to the armoury; they must be dealt with first.
      for (const s of this.map.enemySpots) {
        for (let i = 0; i < s.n; i++) {
          const c = this.spawnEnemy('chicken', s.x + (i - (s.n - 1) / 2) * 55, s.y);
          c.huntT = 30; c.state = 'hunt'; c.alertT = 1;
        }
      }
      this.nav.compute(p.x, p.y);
      this.navT = 0.3;
      this.cam.x = p.x; this.cam.y = p.y;
      this.tutorialT = 0;
      this.sfx.play('deploy');
      return;
    }
    const ex = this.map.extractions.map((e) => ({ e, d: Math.hypot(e.x - sp.x, e.y - sp.y) }));
    let cands = shuffle(ex.filter((o) => o.d > 1300));
    if (cands.length < 2) cands = ex.sort((a, b) => b.d - a.d);
    const gauntlet = this.map.gauntlet;
    this.extracts = gauntlet ? [] : cands.slice(0, 2).map((o) => ({ ...o.e }));
    if (mapId === 'airbase') {
      this.blockedAirbaseExits = this.extracts;
      this.extracts = [];
    }
    for (const s of this.map.enemySpots) {
      if (gauntlet && ENEMIES[s.type].boss) continue;
      const d = Math.hypot(s.x - sp.x, s.y - sp.y);
      if (mapId === 'island' && !ENEMIES[s.type].boss && (d < 720 || Math.random() < 0.15)) continue;
      if (s.type === 'chicken') this.spawnPack(s.x, s.y, s.n);
      else this.spawnEnemy(s.type, s.x, s.y, 'idle');
    }
    if (gauntlet) this.spawnGauntletStage();
    else this.spawnPack(sp.chick[0], sp.chick[1], mapId === 'island' ? 3 : 2);
    this.waveT = 50;
    this.nav.compute(p.x, p.y);
    this.navT = 0.3;
    this.cam.x = p.x; this.cam.y = p.y;
    const firstStage = gauntlet?.[0];
    const briefing = startingVehicle ? '驾驶苍龙重型坦克 · 敌方装甲正从远处合围'
      : mapId === 'airbase' ? '摧毁全部高射炮后开放撤离'
      : firstStage ? `前往${firstStage.name} · ${firstStage.direction}` : '行动开始 · 搜刮物资，活着撤离';
    this.banner = { text: getRaidMap(mapId).name, sub: briefing, color: '#ffd23f', t: 0, dur: 3.4 };
    this.tutorialT = 10;
    if (gauntlet) this.msg('宝库、御花园和撤离点将在双首领击败后开放', '#6dff9e');
    else if (this.extracts.length) this.msg(`撤离点：${this.extracts.map((e) => e.name).join(' / ')}`, '#6dff9e');
    this.sfx.play('deploy');
  }

  /** Revive a fallen player in place (used by the rewarded-ad revive in the mini game shell). */
  revive(hpRatio = 0.6, armorRatio = 0.3) {
    if (this.mode !== 'raid' || !this.player || this.outcome !== 'dead') return false;
    const p = this.player;
    p.dead = false;
    p.hp = Math.max(1, Math.round(p.maxHp * hpRatio));
    p.armor = Math.round(p.armorMax * armorRatio);
    p.hurtT = 0;
    p.flash = 0;
    this.ended = false;
    this.outcome = null;
    this.endT = 0;
    this.endSent = false;
    this.slowT = 0;
    this.slowScale = 1;
    this.hitstop = 0;
    this.search = null;
    this.banner = { text: '广告复活', sub: '重返战场 · 物资保留', color: '#6dff9e', t: 0, dur: 2.6 };
    this.flash = { t: 0.4, color: '160,255,200' };
    this.bullets = this.bullets.filter((b) => b.from === 1 || Math.hypot(b.x - p.x, b.y - p.y) > 260);
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < 300) {
        const a = d > 0 ? Math.atan2(e.y - p.y, e.x - p.x) : Math.random() * TAU;
        e.x = p.x + Math.cos(a) * 320;
        e.y = p.y + Math.sin(a) * 320;
        e.atkCd = Math.max(e.atkCd, 1.2);
        e.reactT = Math.max(e.reactT, 1.2);
      }
    }
    this.msg('复活成功！立刻转移，敌人暂时被击退', '#6dff9e');
    this.sfx.play('extract');
    return true;
  }

  // ---------------------------------------------------------------- spawning & loot tables
  private rollLoot(weights: number[]): ItemDef {
    const r = pickIndex(weights);
    const list = LOOT_BY_RARITY[r];
    return list[Math.floor(Math.random() * list.length)];
  }

  private rollThrowable(): ItemDef {
    const pool: [ItemDef, number][] = [[ITEM_GRENADE, 50], [ITEM_SMOKE, 22], [ITEM_FLASH, 16], [ITEM_FIRE, 12]];
    return pool[pickIndex(pool.map((row) => row[1]))][0];
  }

  private rollItems(type: string): LootItem[] {
    const d = CONTAINER_DEFS[type];
    const out: ItemDef[] = [];
    if (d.special === 'weapon') {
      const bonus = getRaidMap(this.mapId).weaponCacheBonus ?? [];
      const opts = WEAPON_CACHE_LOOT.filter(([id]) => WEAPONS[id]?.rarity !== 5)
        .map(([id, weight]) => [id, bonus.includes(id) ? weight * 2 : weight] as const);
      out.push(weaponItem(opts[pickIndex(opts.map((option) => option[1]))][0]));
      const r = Math.random();
      if (r < 0.4) out.push(armorById(Math.random() < 0.65 ? 'armor1' : 'armor2')!);
      else if (r < 0.7) out.push(this.rollThrowable());
    } else if (d.special === 'med') {
      out.push(ITEM_BANDAGE);
      if (Math.random() < 0.65) out.push(Math.random() < 0.5 ? ITEM_MEDKIT : ITEM_BANDAGE);
      if (Math.random() < 0.3) out.push(this.rollThrowable());
      if (Math.random() < 0.5) out.push(this.rollLoot([30, 40, 22, 7, 1, 0]));
    } else if (d.special === 'vending') {
      const count = randInt(d.min, d.max);
      for (let i = 0; i < count; i++) out.push(VENDING_LOOT[randInt(0, VENDING_LOOT.length - 1)]);
    } else if (d.special === 'treasure') {
      const count = randInt(d.min, d.max);
      for (let i = 0; i < count; i++) out.push(this.rollLoot(d.weights));
      if (Math.random() < 0.35) out.push(this.rollThrowable());
    } else if (d.special === 'coins') {
      out.push(LOOT.find((item) => item.id === 'gold')!);
      if (Math.random() < 0.45) out.push(this.rollLoot([0, 18, 36, 28, 14, 4]));
    } else {
      const n = randInt(d.min, d.max);
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.07) out.push(Math.random() < 0.6 ? ITEM_BANDAGE : this.rollThrowable());
        else out.push(this.rollLoot(d.weights));
      }
    }
    return out.map((def) => ({ def, revealed: false, taken: false, at: 0 }));
  }

  private rollBody(e: Enemy): LootItem[] {
    const out: ItemDef[] = [];
    const encounter = e.def.encounter;
    switch (e.type) {
      case 'chicken':
        if (Math.random() < 0.45) out.push(this.rollLoot([70, 25, 5, 0, 0, 0]));
        break;
      case 'lookout':
      case 'bandit': {
        const n = randInt(1, 3);
        for (let i = 0; i < n; i++) out.push(this.rollLoot([40, 34, 18, 6, 1.6, 0.25]));
        if (e.weapon && WEAPONS[e.weapon.id].rarity < 5 && Math.random() < 0.35) out.push(weaponItem(e.weapon.id));
        if (Math.random() < 0.3) out.push(ITEM_BANDAGE);
        if (Math.random() < 0.12) out.push(this.rollThrowable());
        break;
      }
      case 'shield': {
        const n = randInt(1, 2);
        for (let i = 0; i < n; i++) out.push(this.rollLoot([18, 34, 28, 14, 5, 1]));
        if (e.weapon && WEAPONS[e.weapon.id].rarity < 5 && Math.random() < 0.5) out.push(weaponItem(e.weapon.id));
        if (Math.random() < 0.5) out.push(armorById(Math.random() < 0.6 ? 'armor2' : 'armor3')!);
        break;
      }
      case 'hen': {
        for (let i = 0; i < randInt(1, 3); i++) out.push(this.rollLoot([35, 33, 20, 9, 2.5, 0.5]));
        if (Math.random() < 0.6) out.push(this.rollThrowable());
        break;
      }
      case 'armored':
      case 'elite': {
        const n = randInt(2, 3);
        for (let i = 0; i < n; i++) out.push(this.rollLoot([14, 30, 30, 18, 6.5, 1.2]));
        if (e.weapon && WEAPONS[e.weapon.id].rarity < 5 && Math.random() < 0.55) out.push(weaponItem(e.weapon.id));
        if (Math.random() < 0.4) out.push(armorById(Math.random() < 0.6 ? 'armor2' : 'armor3')!);
        if (Math.random() < 0.3) out.push(ITEM_MEDKIT);
        break;
      }
      case 'goose': {
        out.push(this.rollLoot([0, 0, 0, 0, 1, 0]));
        out.push(this.rollLoot([0, 0, 0, 1, 0, 0]));
        out.push(this.rollLoot([0, 0, 30, 40, 22, 8]));
        out.push(this.rollLoot([0, 0, 30, 40, 22, 8]));
        if (Math.random() < 0.35) out.push(this.rollLoot([0, 0, 0, 0, 0, 1]));
        out.push(weaponItem('lmg'));
        out.push(armorById(Math.random() < 0.6 ? 'armor4' : 'armor5')!);
        break;
      }
    }
    if (encounter) {
      out.push(encounter.trophy);
      for (const reward of encounter.rewardRolls ?? []) {
        for (let i = 0; i < reward.count; i++) out.push(this.rollLoot(reward.weights));
      }
      for (const weapon of encounter.weaponDrops ?? []) out.push(weaponItem(weapon));
      out.push(this.rollLoot(encounter.extraLootWeights));
    }
    return shuffle(out).map((def) => ({ def, revealed: false, taken: false, at: 0 }));
  }

  spawnEnemy(type: EnemyType, x: number, y: number, state: EState = 'idle'): Enemy {
    const def = ENEMIES[type];
    const pos = this.nav.nearestOpen(x, y);
    const wid = def.weapons.length ? def.weapons[Math.floor(Math.random() * def.weapons.length)] : null;
    const w = wid ? WEAPONS[wid] : null;
    const e: Enemy = {
      id: this.nextId++, type, def, x: pos.x, y: pos.y, vx: 0, vy: 0, kvx: 0, kvy: 0, r: def.r,
      hp: def.hp, maxHp: def.hp, armor: def.armor, armorMax: def.armor, aim: Math.random() * TAU,
      state, homeX: pos.x, homeY: pos.y, tx: pos.x, ty: pos.y,
      weapon: w, ammo: w ? w.mag : 0, reloadT: 0, cd: 0.4, burst: 0, burstPause: 0.25,
      losT: Math.random() * 0.2, los: false, canSee: false, vis: false, visA: 0, lastX: pos.x, lastY: pos.y, lostT: 0, huntT: 0,
      strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 1, reactT: 0, alertT: 0, qT: 0, flash: 0, walk: Math.random() * 10, atkCd: 0,
      special: null, specialT: 0, cdx: 0, cdy: 0, honkCd: 4, chargeCd: 6, nadeCd: 1.5 + Math.random() * 1.5, wanderT: Math.random() * 2, dead: false, kick: 0, hurtT: 0, chillT: 0, suppressT: 0, stunT: 0, burnT: 0, radT: 0,
      phase: 0, skillPhase: 0, castCount: 0, castSkill: null,
      lines: [], marks: [], scanA: 0, scanR: 0,
    };
    this.enemies.push(e);
    return e;
  }

  /** Spawn an enemy that immediately and persistently hunts the player. */
  private spawnHunter(type: EnemyType, x: number, y: number): Enemy {
    const e = this.spawnEnemy(type, x, y, 'hunt');
    e.huntT = 30;
    e.alertT = 1;
    e.lastX = this.player.x;
    e.lastY = this.player.y;
    return e;
  }

  private spawnPack(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) this.spawnEnemy('chicken', x + rand(-55, 55), y + rand(-55, 55));
  }

  private spawnSquad(cx: number, cy: number, n: number, minD: number, maxD: number): boolean {
    if (this.enemies.length > 28) return false;
    const p = this.player;
    const cands: { x: number; y: number }[] = [];
    for (const r of this.map.reinforce) {
      const d = Math.hypot(r.x - cx, r.y - cy);
      if (d >= minD && d <= maxD) cands.push(r);
    }
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * TAU, d = rand(minD, maxD);
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      if (x > 40 && x < this.map.w - 40 && y > 40 && y < this.map.h - 40 && this.nav.isOpen(x, y)) cands.push({ x, y });
    }
    const ok = cands.filter((c) => Math.hypot(c.x - p.x, c.y - p.y) > 560 && !this.grid.los(p.x, p.y, c.x, c.y, F_SIGHT));
    if (!ok.length) return false;
    const pt = ok[Math.floor(Math.random() * ok.length)];
    const eliteChance = this.t > 150 ? 0.2 : 0.06;
    for (let i = 0; i < n; i++) {
      const e = this.spawnEnemy(Math.random() < eliteChance ? 'elite' : 'bandit', pt.x + rand(-40, 40), pt.y + rand(-40, 40), 'hunt');
      e.huntT = 40;
    }
    return true;
  }

  // ---------------------------------------------------------------- helpers
  msg(text: string, color = '#fff') {
    this.msgs.push({ text, color, t: 0 });
    if (this.msgs.length > 5) this.msgs.shift();
  }

  text(x: number, y: number, text: string, color: string, size = 16, big = false) {
    // 同一句提示短时间内在附近重复出现时只保留一条，避免满屏刷字遮挡敌人。
    for (const t of this.texts) {
      if (t.text === text && t.max - t.life < 0.6 && Math.abs(t.x - x) < 90 && Math.abs(t.y - y) < 90) return;
    }
    if (this.texts.length > 24) this.texts.shift();
    this.texts.push({ x: x + rand(-6, 6), y, text, color, life: big ? 1.4 : 0.7, max: big ? 1.4 : 0.7, size, vy: big ? -34 : -58 });
  }

  /** 伤害数字按敌人合并：连射时同一只鸭子只显示一个不断累加的数字，而不是一串数字。 */
  private damageText(e: Enemy, x: number, y: number, dmg: number, crit: boolean, armorHit: boolean) {
    const cur = this.texts.find((t) => t.owner === e && t.life > 0.15);
    const sum = (cur?.sum ?? 0) + dmg;
    const color = crit ? PROJECTILE_CORE : armorHit ? '#9cc8ff' : '#ffffff';
    if (cur) {
      cur.sum = sum;
      cur.text = String(Math.round(sum));
      if (crit || cur.color !== PROJECTILE_CORE) cur.color = color;
      cur.size = Math.max(cur.size, crit ? 22 : 16);
      cur.x = x; cur.y = Math.min(cur.y, y);
      cur.life = cur.max = 0.7; cur.vy = -40;
      return;
    }
    if (this.texts.length > 24) this.texts.shift();
    this.texts.push({ x, y, text: String(Math.round(dmg)), color, life: 0.7, max: 0.7, size: crit ? 22 : 16, vy: -58, owner: e, sum: dmg });
  }

  addTrauma(v: number) { this.cam.trauma = Math.min(0.7, this.cam.trauma + v * 0.6); }

  P(type: number, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string): Particle | null {
    if (this.particles.length >= this.maxParticles) return null;
    const q: Particle = { x, y, z: 0, vx, vy, vz: 0, life, max: life, size, color, type, rot: 0, vr: 0, drag: 0, grow: 0 };
    this.particles.push(q);
    return q;
  }

  feathers(x: number, y: number, n: number, colors: string[], dx = 0, dy = 0, power = 1) {
    const dir = dx !== 0 || dy !== 0 ? Math.atan2(dy, dx) : 0;
    for (let i = 0; i < n; i++) {
      const a = dx !== 0 || dy !== 0 ? dir + (Math.random() - 0.5) * 1.8 : Math.random() * TAU;
      const sp = (50 + Math.random() * 230) * power;
      const q = this.P(P_FEATHER, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 2.5 + Math.random() * 3, 2.6 + Math.random() * 3, colors[Math.floor(Math.random() * colors.length)]);
      if (q) { q.z = 6 + Math.random() * 14; q.vz = 40 + Math.random() * 90 * power; q.rot = Math.random() * TAU; q.vr = (Math.random() - 0.5) * 12; }
    }
  }

  sparks(x: number, y: number, n: number, color: string, dir: number, spread: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const sp = speed * (0.4 + Math.random() * 0.8);
      const q = this.P(P_SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.12 + Math.random() * 0.22, 1.5 + Math.random() * 1.5, color);
      if (q) q.drag = 6;
    }
  }

  puff(x: number, y: number, n: number, color: string, size: number, speed: number, life = 0.6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = Math.random() * speed;
      const q = this.P(P_DUST, x + rand(-4, 4), y + rand(-4, 4), Math.cos(a) * sp, Math.sin(a) * sp, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.6), color);
      if (q) { q.drag = 4; q.grow = size * 1.4; }
    }
  }

  screenToWorld(sx: number, sy: number) {
    if (this.groundFromScreen) return this.groundFromScreen(sx, sy);
    const c = this.cam;
    return { x: c.x + c.kx + (sx - this.viewW / 2) / c.zoom, y: c.y + c.ky + (sy - this.viewH / 2) / c.zoom };
  }

  private groundOffset(dx: number, dy: number) {
    if (!this.groundFromScreen) return { x: dx / this.cam.zoom, y: dy / this.cam.zoom };
    const cx = this.viewW / 2, cy = this.viewH / 2;
    const origin = this.groundFromScreen(cx, cy);
    const end = this.groundFromScreen(cx + dx, cy + dy);
    return { x: end.x - origin.x, y: end.y - origin.y };
  }

  contDist(c: Container, x: number, y: number) {
    if (c.body) return Math.max(0, Math.hypot(c.x - x, c.y - y) - 12);
    const qx = clamp(x, c.x - c.w / 2, c.x + c.w / 2), qy = clamp(y, c.y - c.h / 2, c.y + c.h / 2);
    return Math.hypot(x - qx, y - qy);
  }

  get lootValue() {
    let v = 0;
    for (const it of this.player.backpack) v += it.def.value;
    return v;
  }

  // ---------------------------------------------------------------- main update
  update(rawDt: number) {
    this.realT += rawDt;
    let scale = 1;
    if (this.hitstop > 0) { this.hitstop -= rawDt; scale = 0.07; }
    else if (this.slowT > 0) { this.slowT -= rawDt; scale = this.slowScale; }
    const dt = rawDt * scale;
    const p = this.player;
    if (!this.ended) {
      this.t += dt;
      if (this.vehicles.length) {
        this.updateVehicles(dt);
        if (!this.activeVehicle) {
          this.updateContainers(dt);
          this.input.interactVisible ||= this.nearVehicle !== null;
        }
      } else {
        this.updatePlayer(dt);
        this.updateContainers(dt);
      }
      this.updateHostileArmor(dt);
      if (this.training) this.checkTutorialProgress();
      if (this.mode !== 'range') {
        this.updateExtraction(dt);
        if (!this.training) this.updateWaves();
        if (this.timeLimit - this.t <= 0) this.finish('mia');
      }
    } else {
      const previousEndT = this.endT;
      this.endT += rawDt;
      const held = p.weapons[p.cur];
      if (this.outcome === 'extract' && this.extractCelebration === 'salute' && held) {
        for (const shot of CELEBRATION_SHOTS) {
          if (previousEndT < shot && this.endT >= shot) this.sfx.play(held.def.sound, undefined, undefined, .65);
        }
      }
      p.vx *= 0.9; p.vy *= 0.9;
      if (this.endT > (this.outcome === 'extract' ? EXTRACT_CELEBRATION_TIME : 1.9) && !this.endSent) {
        this.endSent = true;
        this.settleSourceKills(true);
        this.onGameOver(this.buildResult());
      }
    }
    this.navT -= dt;
    if (this.navT <= 0 && !p.dead) { this.navT = 0.3; this.nav.compute(p.x, p.y); }
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.updateGrenades(dt);
    this.updateSmokes(dt);
    this.updateFires(dt);
    this.updateBooms(dt);
    this.settleSourceKills();
    this.updateMines(dt);
    this.updateIcewalls(dt);
    this.updateFx(dt, rawDt);
    this.updateCamera(rawDt);
    this.sfx.lx = p.x; this.sfx.ly = p.y;
  }

  updateDemo(dt: number) {
    this.realT += dt;
    this.t += dt;
    const T = this.realT;
    this.cam.x = 1600 + Math.sin(T * 0.045) * 1050;
    this.cam.y = 1200 + Math.sin(T * 0.031 + 1) * 720;
    this.cam.zoom = this.cam.base * 0.92;
    this.cam.sx = 0; this.cam.sy = 0; this.cam.kx = 0; this.cam.ky = 0;
    this.updateEnemies(dt);
    this.updateFx(dt, dt);
  }

  /** keeps ambient fx alive while overlays are shown */
  updateIdle(dt: number) {
    this.realT += dt;
    this.updateFx(dt * 0.5, dt);
  }

  // ---------------------------------------------------------------- player
  private spawnVehicle(spot: VehicleSpot, baseHp: number = VEHICLES[spot.kind].hp) {
    const tank = isMainBattleTank(spot.kind);
    const maxHp = tank ? baseHp * 3 : baseHp;
    const v: Vehicle = {
      ...spot, aim: spot.heading, altitude: 0, flying: false, throttle: 0,
      shotCd: spot.hostile ? 1.2 + (this.vehicles.length % 4) * .38 : 0,
      bombCd: 0, propeller: 0, hp: maxHp, maxHp, wreck: null,
    };
    if (tank) {
      const maxArmor = Math.round(maxHp * .4);
      v.tank = { armor: maxArmor, maxArmor, damage: { hull: 0, turret: 0, engine: 0, leftTrack: 0, rightTrack: 0 } };
    }
    this.vehicles.push(v);
    return v;
  }

  private enterVehicle(v: Vehicle) {
    const p = this.player;
    this.activeVehicle = v;
    this.nearVehicle = null;
    this.bagOpen = this.input.bagOpen = false;
    this.input.interactVisible = true;
    p.rollT = p.kvx = p.kvy = p.vx = p.vy = 0;
    p.x = v.x;
    p.y = v.y;
  }

  get drivingSidearm(): WeaponInst | undefined {
    if (!this.activeVehicle || !isCivilianVehicle(this.activeVehicle.kind)) return;
    const { weapons, cur } = this.player;
    const equipped = weapons[cur];
    if (equipped && weaponCategory(equipped.def.id) === '手枪') return equipped;
    return weapons.find((weapon): weapon is WeaponInst => !!weapon && weaponCategory(weapon.def.id) === '手枪');
  }

  private ramEnemies(v: Vehicle, oldX: number, oldY: number, dt: number, mask: number) {
    const damage = vehicleRamDamage(v.kind);
    if (damage === 0) return;
    const dx = v.x - oldX, dy = v.y - oldY;
    const distance = Math.hypot(dx, dy);
    if (distance === 0 || distance < RAM_MIN_SPEED * dt) return;
    const radius = VEHICLES[v.kind].radius;
    for (const e of this.enemies) {
      if (e.dead || (this.ramReadyAt.get(e) ?? 0) > this.t) continue;
      const t = segCircle(oldX, oldY, dx, dy, e.x, e.y, radius + e.r);
      if (t < 0) continue;
      const x = oldX + dx * t, y = oldY + dy * t;
      if (this.grid.raycast(x, y, e.x, e.y, mask | F_BULLET, this.hit)) continue;
      this.ramReadyAt.set(e, this.t + RAM_HIT_COOLDOWN);
      this.damageEnemy(e, damage, dx / distance, dy / distance, false, e.x, e.y, false, 0, 'ram');
    }
  }

  vehicleLocked(v: Vehicle) {
    return v.unlockBoss !== undefined && this.enemies.some(e => e.type === v.unlockBoss && !e.dead);
  }

  get airbaseGunsRemaining() {
    if (this.mapId !== 'airbase') return 0;
    return this.vehicles.filter(v => v.hostile && v.kind === 'antiair' && v.hp > 0).length;
  }

  private vehicleSpace(x: number, y: number, radius: number, vehicle: Vehicle | null, mask: number) {
    const position = { x, y };
    if (x < radius || y < radius || x > this.map.w - radius || y > this.map.h - radius) return false;
    if (this.grid.resolve(position, radius, mask)) return false;
    if (this.icewalls.some(w => !w.dead && Math.hypot(w.x - x, w.y - y) < w.r + radius)) return false;
    return !this.vehicles.some(other => other !== vehicle && !other.flying && other.altitude < 10
      && Math.hypot(other.x - x, other.y - y) < radius + VEHICLES[other.kind].radius);
  }

  private vehicleExit(v: Vehicle) {
    const radius = VEHICLES[v.kind].radius + this.player.r + 9;
    for (const offset of [Math.PI / 2, -Math.PI / 2, Math.PI, 0]) {
      const angle = v.heading + offset;
      const x = v.x + Math.cos(angle) * radius, y = v.y + Math.sin(angle) * radius;
      if (this.vehicleSpace(x, y, this.player.r, v, F_MOVE)) return { x, y };
    }
  }

  private defendVehicleRange(dt: number, v: Vehicle) {
    this.rangeDefenseCd -= dt;
    if (this.rangeDefenseCd > 0) return;
    const airborne = v.altitude > 25;
    const sources = airborne ? this.rangeDrones.filter(d => d.reset <= 0)
      : this.map.solids.filter(s => s.kind === 'range_target' && this.grid.los(s.x, s.y, v.x, v.y, F_SIGHT));
    let source: { x: number; y: number } | undefined;
    let distance = airborne ? 585 : 525;
    for (const candidate of sources) {
      const d = Math.hypot(candidate.x - v.x, candidate.y - v.y);
      if (d > 30 && d < distance) { source = candidate; distance = d; }
    }
    if (!source) return;
    this.rangeDefenseCd = airborne ? .63 : .72;
    const z = airborne ? 102 : 25;
    const speed = airborne ? 830 : 740;
    const vx = (v.x - source.x) / distance * speed, vy = (v.y - source.y) / distance * speed;
    const muzzle = airborne ? 16 : 28;
    this.bullets.push({ x: source.x + vx / speed * muzzle, y: source.y + vy / speed * muzzle, ox: source.x, oy: source.y,
      vx, vy, z, vz: airborne ? (v.altitude + 16 - z) / (distance / speed) : 0, antiAir: airborne,
      dmg: airborne ? 40 : 56, life: distance / speed + .15, from: 1, src: null, pierce: 0, crit: false, w: 3.9,
      shape: airborne ? 'needle' : 'shell' });
    this.sfx.play('eshot', source.x, source.y);
  }

  private damageVehicle(v: Vehicle, damage: number, playerCredit: boolean, x: number, y: number, z?: number) {
    if (v.hp <= 0 || damage <= 0 || this.vehicleLocked(v)) return;
    if (v.tank) {
      const absorbed = Math.min(v.tank.armor, damage);
      v.tank.armor -= absorbed;
      damage -= absorbed;
      if (damage <= 0) return;
      v.tank.damage[tankPartAt(v, x, y, z)] += Math.min(v.hp, damage);
    }
    v.hp = Math.max(0, v.hp - damage);
    if (v.hp > 0) return;
    const def = VEHICLES[v.kind], airborne = def.movement === 'air' && v.altitude > 1;
    if (playerCredit && v.hostile && v !== this.activeVehicle && this.mode === 'raid' && !this.ended) {
      const points = isMainBattleTank(v.kind) ? 10000 : def.movement === 'air' ? 12000 : def.movement === 'fixed' ? 6000 : 4500;
      this.stats.killScore += points;
      this.showKillBanner('vehicle', '载具摧毁', def.name, points);
    }
    const drift = airborne ? Math.max(90, def.speed * v.throttle * .56) : 0;
    v.wreck = { age: 0, drift, piloted: this.activeVehicle === v, fragments: this.detachVehicleParts(v, drift) };
    v.flying = false;
    if (airborne) {
      const flare = this.P(P_FIRE, v.x, v.y, 0, 0, .46, 22, '#ff9c4a');
      if (flare) flare.z = v.altitude + 15;
    } else this.explode(v.x, v.y, 105, 0);
    if (v.hostile && v.kind === 'antiair' && this.mapId === 'airbase') {
      const remaining = this.airbaseGunsRemaining;
      if (remaining) this.msg(`敌方高射炮已击毁 · 剩余高射炮 ${remaining}`, '#ffcb7a');
      else {
        this.extracts = this.blockedAirbaseExits;
        this.blockedAirbaseExits = [];
        this.msg('防空火力已清除 · 撤离点开放', '#6dff9e');
        this.banner = { text: '防空火力已清除', sub: '前往地图上标出的撤离点', color: '#6dff9e', t: 0, dur: 3 };
      }
    }
    if (this.activeVehicle !== v) return;
    this.activeVehicle = null;
    this.nearVehicle = null;
    this.input.interactVisible = false;
    const p = this.player;
    if (!airborne) {
      const exit = this.vehicleExit(v) ?? this.map.spawns[0];
      p.x = exit.x; p.y = exit.y;
      p.hp = Math.max(0, p.hp - Math.ceil(p.maxHp / 2));
      this.msg('载具被击毁 · 驾驶员损失一半最大生命', '#ffab79');
      p.flash = .22;
      if (p.hp > 0) return;
    }
    p.hp = 0;
    this.finish('dead');
    this.banner = { text: airborne ? '飞机坠毁' : '驾驶员阵亡', sub: '可重新部署', color: '#ff7866', t: 0, dur: 3 };
  }

  private detachVehicleParts(v: Vehicle, drift: number): VehicleFragment[] {
    if (VEHICLES[v.kind].movement === 'air') {
      const yaw = v.heading + Math.PI / 2;
      const axisX = Math.cos(yaw), axisY = Math.sin(yaw);
      const forwardX = Math.cos(v.heading), forwardY = Math.sin(v.heading);
      const transport = v.kind === 'transport';
      return [-1, 1].map(side => {
        const offset = (transport ? 52 : 35) * side;
        return { kind: 'wing', side, x: v.x + offset * axisX, y: v.y + offset * axisY,
          z: v.altitude + (transport ? 37 : 15), vx: forwardX * drift + axisX * side * 142,
          vy: forwardY * drift + axisY * side * 142, vz: 80, yaw, tumble: 0, landed: false };
      });
    }
    if (VEHICLES[v.kind].movement !== 'ground' || v.kind.startsWith('pickup') || v.kind.startsWith('sedan')) return [];
    const angle = v.heading + 1.28;
    const [mountX, mountY] = isMainBattleTank(v.kind) ? (v.kind === 'tank' ? [7, 0] : [5, 0])
      : v.kind === 'aav' ? [-20, -5] : [-9, 0];
    const c = Math.cos(v.heading + Math.PI), s = Math.sin(v.heading + Math.PI);
    return [{ kind: 'turret', side: 1, x: v.x + mountX * c - mountY * s, y: v.y + mountX * s + mountY * c, z: VEHICLES[v.kind].height,
      vx: Math.cos(angle) * 116, vy: Math.sin(angle) * 116, vz: 182, yaw: v.aim + Math.PI, tumble: 0, landed: false }];
  }

  private updateVehicleFragment(part: VehicleFragment, dt: number) {
    if (part.landed) return;
    part.x = clamp(part.x + part.vx * dt, 9, this.map.w - 9);
    part.y = clamp(part.y + part.vy * dt, 9, this.map.h - 9);
    part.z += part.vz * dt;
    part.vz -= 470 * dt;
    part.yaw += part.side * 2.7 * dt;
    part.tumble += part.side * 6.8 * dt;
    if (part.z > 7) return;
    part.z = 7;
    part.landed = true;
    this.puff(part.x, part.y, 9, '#aa8d71', 15, 105, .42);
    this.sparks(part.x, part.y, 9, '#ffbc67', 0, TAU, 175);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      const chip = this.P(P_DEBRIS, part.x, part.y, Math.cos(a) * 120, Math.sin(a) * 120, .58, 4 + i % 3, '#5d5248');
      if (chip) { chip.z = 7; chip.vz = 70 + i * 13; chip.vr = 8; }
    }
    this.sfx.play('hit', part.x, part.y);
  }

  private updateVehicles(dt: number) {
    const p = this.player, input = this.input;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.airstrike) {
        const finished = v.wreck ? v.wreck.age > 8 : this.updateAirstrike(v, dt);
        if (finished) this.vehicles.splice(i, 1);
        continue;
      }
      if (v.hp <= 0) continue;
      v.shotCd = Math.max(0, v.shotCd - dt);
      v.bombCd = Math.max(0, v.bombCd - dt);
      if (v.kind === 'transport') v.propeller += dt * (v === this.activeVehicle ? 31 : 8);
    }
    for (const [i, drone] of this.rangeDrones.entries()) {
      drone.reset = Math.max(0, drone.reset - dt);
      const a = this.t * .62 + i * TAU / 3;
      drone.x = 2230 + Math.cos(a) * 278;
      drone.y = 820 + Math.sin(a) * 160;
      drone.heading = Math.atan2(Math.cos(a) * 160, -Math.sin(a) * 278);
    }
    for (let i = this.rangeBombs.length - 1; i >= 0; i--) {
      const bomb = this.rangeBombs[i];
      bomb.z -= dt * (bomb.napalm ? 430 : 250);
      bomb.x += bomb.vx * dt;
      bomb.y += bomb.vy * dt;
      if (bomb.z > 0) continue;
      this.rangeBombs.splice(i, 1);
      if (bomb.napalm) {
        if (bomb.x <= 0 || bomb.x >= this.map.w || bomb.y <= 0 || bomb.y >= this.map.h) continue;
        this.explode(bomb.x, bomb.y, 78, bomb.napalm.damage, true);
        this.fires.push({ x: bomb.x, y: bomb.y, t: 0, r: 67, dur: bomb.napalm.duration, tick: 0, hostile: true });
      } else this.explode(bomb.x, bomb.y, 132, 100);
    }
    const occupied = this.activeVehicle;
    if (!occupied) {
      const oldX = p.x, oldY = p.y;
      this.updatePlayer(dt);
      if (!this.vehicleSpace(p.x, p.y, p.r, null, F_MOVE)) { p.x = oldX; p.y = oldY; }
      const nearest = this.vehicles.reduce<Vehicle | null>((best, vehicle) => {
        if (vehicle.hp <= 0 || vehicle.hostile) return best;
        if (Math.hypot(vehicle.x - p.x, vehicle.y - p.y) > VEHICLES[vehicle.kind].radius + 44) return best;
        return !best || Math.hypot(vehicle.x - p.x, vehicle.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? vehicle : best;
      }, null);
      this.nearVehicle = nearest;
      input.interactVisible = nearest !== null || this.nearC !== null;
      if (nearest && input.consume('interact')) {
        if (this.vehicleLocked(nearest)) this.msg('击败烈焰王牌后解锁战斗机', '#ffca7e');
        else this.enterVehicle(nearest);
      }
      return;
    }

    const v = occupied, def = VEHICLES[v.kind];
    this.nearVehicle = null;
    input.interactVisible = true;
    if (input.consume('interact')) {
      if (v.flying || v.altitude > 1) this.msg('请先降落再离开飞机', '#ffca7e');
      else {
        const exit = this.vehicleExit(v);
        if (exit) {
          p.x = exit.x; p.y = exit.y;
          this.activeVehicle = null;
          v.throttle = 0;
          return;
        }
        this.msg('这里没有安全的下车位置', '#ffca7e');
      }
    }

    input.moveVec(this.mv);
    const move = this.groundOffset(this.mv.x, this.mv.y);
    const magnitude = Math.hypot(this.mv.x, this.mv.y);
    if (def.movement === 'air' && input.consume('roll')) {
      if (v.flying) {
        if (this.vehicleSpace(v.x, v.y, def.radius, v, F_MOVE)) {
          v.flying = false;
          v.throttle = 0;
        } else this.msg('请飞到空地上方再降落', '#ffca7e');
      } else v.flying = true;
    }
    if (def.movement !== 'fixed') {
      if (magnitude > .1) v.heading = turnToward(v.heading, Math.atan2(move.y, move.x), dt * (v.flying ? 3.1 : 6));
      const landing = !v.flying && v.altitude > 1;
      const target = landing ? 0 : v.flying ? Math.max(.53, magnitude) : magnitude;
      v.throttle += (target - v.throttle) * Math.min(1, dt * 5);
      v.altitude = Math.max(0, Math.min(118, v.altitude + (v.flying ? 155 : -190) * dt));
      const speed = def.movement === 'air' && !v.flying ? 112 : def.speed;
      const x = clamp(v.x + Math.cos(v.heading) * speed * v.throttle * dt, def.radius, this.map.w - def.radius);
      const y = clamp(v.y + Math.sin(v.heading) * speed * v.throttle * dt, def.radius, this.map.h - def.radius);
      const mask = v.kind === 'aav' ? F_VEHICLE_BANK : F_MOVE;
      if (v.flying && v.altitude > 24 || this.vehicleSpace(x, y, def.radius, v, mask)) {
        const oldX = v.x, oldY = v.y;
        v.x = x; v.y = y;
        this.ramEnemies(v, oldX, oldY, dt, mask);
      } else if (!landing) {
        v.throttle = 0;
      }
    }
    p.x = v.x; p.y = v.y;
    if (this.mapId === 'vehicleRange') this.defendVehicleRange(dt, v);
    if (!input.touchMode && input.mouseX > -100) {
      const point = this.screenToWorld(input.mouseX, input.mouseY);
      p.aim = Math.atan2(point.y - v.y, point.x - v.x);
    } else if (input.aimActive()) {
      const a = input.aimAngle();
      const aim = this.groundOffset(Math.cos(a), Math.sin(a));
      p.aim = Math.atan2(aim.y, aim.x);
    }
    v.aim = turnToward(v.aim, def.movement === 'air' ? v.heading : p.aim, dt * 6);
    const fire = input.firing();
    const bomb = input.consume('grenade');
    if (isCivilianVehicle(v.kind)) {
      const sidearm = this.drivingSidearm;
      if (!sidearm) return;
      this.updateWeaponTimer(sidearm, dt);
      p.bloom = Math.max(0, p.bloom - dt * .35);
      if (input.consume('reload') || sidearm.ammo === 0) this.startReload(sidearm);
      if (fire && sidearm.cd <= 0 && sidearm.reloadT <= 0 && sidearm.ammo > 0) this.playerFire(sidearm, v);
      return;
    }
    if (v.altitude > 28 && (v.kind === 'fighter' && bomb || v.kind === 'transport' && (fire || bomb)) && v.bombCd === 0) {
      v.bombCd = v.kind === 'transport' ? .55 : 1.15;
      this.rangeBombs.push({ x: v.x, y: v.y, z: v.altitude + 15,
        vx: Math.cos(v.heading) * def.speed * .39, vy: Math.sin(v.heading) * def.speed * .39 });
      this.sfx.play('throw', v.x, v.y);
    }
    if (!fire || !def.rate || v.shotCd > 0 || (v.kind === 'fighter' && v.altitude <= 28)) return;
    v.shotCd = def.rate;
    const dx = Math.cos(v.aim), dy = Math.sin(v.aim);
    const shell = isMainBattleTank(v.kind) || v.kind === 'howitzer';
    const aa = v.kind === 'antiair';
    const speed = aa ? 1060 : shell ? 790 : 1190;
    const z = v.altitude + def.height;
    this.bullets.push({ x: v.x + dx * def.muzzle, y: v.y + dy * def.muzzle, ox: v.x, oy: v.y,
      vx: dx * speed, vy: dy * speed, z, vz: aa ? 130 : v.kind === 'fighter' ? -340 : 0, antiAir: aa, vehicle: v,
      dmg: shell ? 85 : 22, life: aa ? .94 : shell ? 1.05 : .7, from: 0, src: null, pierce: 0, crit: false,
      w: shell ? 4.5 : 2.5, shape: shell ? 'shell' : aa ? 'needle' : 'spindle',
      explosive: shell, blastR: shell ? 112 : undefined, blastDmg: shell ? 92 : undefined });
    const flash = this.P(P_MUZZLE, v.x + dx * def.muzzle, v.y + dy * def.muzzle, 0, 0, .14, shell ? 16 : 9, '#ffbf64');
    if (flash) flash.z = z;
    this.stats.shots++;
    this.sfx.play(shell ? 'shotgun' : 'rifle', v.x, v.y);
  }

  private updateHostileArmor(dt: number) {
    const p = this.player;
    if (p.dead || this.ended) return;
    const target = this.activeVehicle;
    const height = target ? target.altitude + 20 : 17;
    const airborne = height > 55;
    for (const v of this.vehicles) {
      if (!v.hostile || v.hp <= 0 || v.airstrike) continue;
      if (v.approach && this.t < 2.5) continue;
      const aa = v.kind === 'antiair';
      const artillery = v.kind === 'howitzer';
      const armoredCar = v.kind === 'btr';
      const def = VEHICLES[v.kind];
      const distance = Math.hypot(p.x - v.x, p.y - v.y);
      const range = aa ? (airborne ? 970 : 400) : artillery ? 720 : armoredCar ? 540 : 610;
      if (distance > (def.movement === 'fixed' || v.guardStage !== undefined ? range : 1100) && !v.approach) continue;
      const clear = this.grid.los(v.x, v.y, p.x, p.y, F_SIGHT);
      if (v.approach && (Math.hypot(v.approach.x - v.x, v.approach.y - v.y) < 38 || distance < 390 && clear)) v.approach = undefined;
      if (def.movement === 'ground' && v.guardStage === undefined && (v.approach || !airborne && (distance > 290 || !clear))) {
        this.advanceHostileArmor(v, v.approach ?? p, dt);
      }
      let dxToTarget = p.x - v.x, dyToTarget = p.y - v.y;
      const speed = aa ? 880 : artillery ? 500 : armoredCar ? 675 : 480;
      if (aa && airborne && target?.flying) {
        const flightSpeed = VEHICLES[target.kind].speed * target.throttle;
        const vx = Math.cos(target.heading) * flightSpeed, vy = Math.sin(target.heading) * flightSpeed;
        const flightTime = distance / speed;
        const interceptTime = Math.min(1, Math.hypot(dxToTarget + vx * flightTime, dyToTarget + vy * flightTime) / speed);
        dxToTarget += vx * interceptTime;
        dyToTarget += vy * interceptTime;
      }
      const angle = Math.atan2(dyToTarget, dxToTarget);
      v.aim = turnToward(v.aim, angle, dt * (aa ? 4.8 : 2.8));
      if (v.shotCd > 0 || distance > range || (airborne ? !aa : !clear) || Math.abs(angDiff(v.aim, angle)) > .13) continue;
      v.shotCd = aa ? (airborne ? .46 : 1.05) : armoredCar ? .63 : (artillery ? 3.9 : 2.7) + Math.random() * .85;
      const dx = Math.cos(v.aim), dy = Math.sin(v.aim);
      const muzzle = Math.min(def.muzzle, distance * .65);
      const x = v.x + dx * muzzle, y = v.y + dy * muzzle;
      const z = aa && airborne ? def.height : 29;
      this.bullets.push({ x, y, ox: v.x, oy: v.y, vx: dx * speed, vy: dy * speed, z,
        vz: aa && airborne ? (height - z) * speed / Math.max(1, Math.hypot(dxToTarget, dyToTarget) - muzzle) : 0,
        antiAir: aa && airborne, vehicle: v, from: 1, src: null, pierce: 0, crit: false,
        dmg: aa ? (airborne ? 22 : 11) : artillery ? 21 : armoredCar ? 8 : 14,
        life: aa ? 1.4 : artillery ? 1.55 : armoredCar ? .88 : 1.35, w: aa || armoredCar ? 2.7 : 4.3,
        shape: aa ? 'needle' : armoredCar ? 'spindle' : 'shell',
        explosive: !aa && !armoredCar, blastR: artillery ? 100 : 75, blastDmg: artillery ? 16 : 8 });
      const flash = this.P(P_MUZZLE, x, y, 0, 0, .12, aa ? 9 : 14, '#ffab64');
      if (flash) flash.z = z;
      this.sfx.play(aa || armoredCar ? 'eshot' : 'shotgun', v.x, v.y);
    }
  }

  private advanceHostileArmor(v: Vehicle, target: { x: number; y: number }, dt: number) {
    const p = this.player;
    const angle = Math.atan2(target.y - v.y, target.x - v.x);
    const radius = VEHICLES[v.kind].radius;
    const step = (v.kind === 'btr' ? 138 : 105) * dt;
    for (const offset of [0, .65, -.65, 1.25, -1.25]) {
      const heading = turnToward(v.heading, angle + offset, dt * 3.4);
      const x = v.x + Math.cos(heading) * step, y = v.y + Math.sin(heading) * step;
      if (Math.hypot(p.x - x, p.y - y) < radius + (this.activeVehicle ? VEHICLES[this.activeVehicle.kind].radius : p.r) + 4
        || !this.vehicleSpace(x, y, radius, v, F_MOVE)) continue;
      v.x = x; v.y = y; v.heading = heading;
      break;
    }
  }

  private updateAirstrike(v: Vehicle, dt: number) {
    const attack = v.airstrike!;
    const remaining = Math.hypot(attack.endX - v.x, attack.endY - v.y);
    const speed = 710;
    const step = Math.min(remaining, speed * dt);
    v.x += Math.cos(v.heading) * step;
    v.y += Math.sin(v.heading) * step;
    v.bombCd -= dt;
    if (v.bombCd <= 0 && remaining > 85) {
      const strafe = attack.skill === 'strafe';
      const delay = strafe ? .14 : .26;
      const x = v.x + Math.cos(v.heading) * speed * delay, y = v.y + Math.sin(v.heading) * speed * delay;
      v.bombCd = strafe ? .115 : .24;
      if (x > 0 && x < this.map.w && y > 0 && y < this.map.h) {
        const vx = Math.cos(v.heading) * speed, vy = Math.sin(v.heading) * speed;
        if (strafe) {
          this.booms.push({ x, y, t: delay, r: 53, dmg: attack.damage, hostile: true });
          this.bullets.push({ x: v.x, y: v.y, ox: v.x, oy: v.y, z: v.altitude, vz: -v.altitude / delay,
            vx, vy, life: delay, dmg: 0, from: 1, src: null, pierce: 0, crit: false, w: 2.7, shape: 'spindle', vehicle: v });
        } else this.rangeBombs.push({ x: v.x, y: v.y, z: v.altitude, vx, vy, napalm: attack });
      }
    }
    return remaining <= step;
  }

  private updatePlayer(dt: number) {
    const p = this.player, inp = this.input;
    if (p.dead) return;
    p.rollCd -= dt; p.hurtT -= dt; p.flash -= dt; p.chillT = Math.max(0, p.chillT - dt);
    p.armorInvuln = Math.max(0, p.armorInvuln - dt);
    p.armorAegisCd = Math.max(0, p.armorAegisCd - dt);
    p.noHitT = Math.max(0, p.noHitT - dt);
    if (p.armorRegen > 0 && p.noHitT <= 0 && p.armor < p.armorMax) {
      p.armor = Math.min(p.armorMax, p.armor + p.armorRegen * dt);
    }
    p.kick *= Math.exp(-dt * 18);
    p.bloom = Math.max(0, p.bloom - dt * 0.35);
    this.dodgeT -= dt;
    inp.moveVec(this.mv);
    let mx = this.mv.x, my = this.mv.y;
    const mmag = Math.hypot(mx, my);
    if (this.groundFromScreen && mmag > 0) {
      const step = this.groundOffset(mx, my);
      const scale = mmag / (Math.hypot(step.x, step.y) || 1);
      mx = step.x * scale;
      my = step.y * scale;
    }

    if (!inp.touchMode) {
      if (inp.mouseX > -100) {
        const w = this.screenToWorld(inp.mouseX, inp.mouseY);
        p.aim = Math.atan2(w.y - p.y, w.x - p.x);
        this.aimDist = Math.hypot(w.x - p.x, w.y - p.y);
      } else if (mmag > 0.2) p.aim = turnToward(p.aim, Math.atan2(my, mx), dt * 10);
    } else if (inp.aimActive()) {
      const a = inp.aimAngle();
      const stick = this.groundOffset(Math.cos(a), Math.sin(a));
      p.aim = this.aimAssist(Math.atan2(stick.y, stick.x));
    } else if (mmag > 0.2) {
      p.aim = turnToward(p.aim, Math.atan2(my, mx), dt * 10);
    }

    if (inp.consume('bag')) this.bagOpen = !this.bagOpen;
    if (inp.consume('dropLowest')) this.dropLowestValue();
    if (this.bagOpen) inp.held.clear();
    if (inp.consume('swap')) this.swapWeapon(p.cur === 0 ? 1 : 0);
    if (inp.consume('slot1')) this.swapWeapon(0);
    if (inp.consume('slot2')) this.swapWeapon(1);
    if (inp.consume('bagSwap') && !this.bagOpen) {
      const index = p.backpack.findIndex(({ def }) => def.kind === 'weapon' && !!def.weapon);
      if (index < 0) this.msg('背包里没有武器', '#ffd98a');
      else this.equipFromBag(index, p.cur);
    }
    const w = p.weapons[p.cur] ?? p.weapons[1];
    if (w) this.updateWeaponTimer(w, dt);
    if (inp.consume('reload') && w) this.startReload(w);

    if (inp.consume('roll')) this.bufRoll = 0.18;
    this.bufRoll -= dt;
    if (this.bufRoll > 0 && p.rollCd <= 0 && p.rollT <= 0) {
      this.bufRoll = 0;
      let dx = mx, dy = my;
      if (mmag < 0.2) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
      const l = Math.hypot(dx, dy) || 1;
      p.rollDx = dx / l; p.rollDy = dy / l;
      p.rollT = 0.3; p.rollCd = p.rollCdMax;
      if (p.healT > 0) { p.healT = 0; p.healType = null; }
      this.sfx.play('roll');
      this.puff(p.x, p.y + 6, 8, 'rgba(214,196,160,0.5)', 7, 90);
    }

    // short input buffers so presses during a roll are not swallowed
    if (inp.consume('heal')) this.bufHeal = 0.35;
    this.bufHeal -= dt;
    if (this.bufHeal > 0 && p.rollT <= 0) { this.bufHeal = 0; this.startHeal(); }
    if (p.healT > 0) {
      p.healT -= dt;
      if (p.healT <= 0) this.finishHeal();
    }
    if (inp.consume('throwableNext')) this.cycleThrowable();
    if (inp.consume('grenade')) this.bufNade = 0.35;
    this.bufNade -= dt;
    if (this.bufNade > 0 && p.rollT <= 0) { this.bufNade = 0; this.throwGrenade(); }

    if (p.rollT > 0) {
      p.rollT -= dt;
      const sp = 610 * (0.55 + 0.45 * Math.max(0, p.rollT / 0.3));
      p.vx = p.rollDx * sp; p.vy = p.rollDy * sp;
      if (Math.random() < 0.6) this.puff(p.x - p.rollDx * 10, p.y - p.rollDy * 10 + 6, 1, 'rgba(214,196,160,0.45)', 6, 30, 0.4);
    } else {
      let speed = characterMoveSpeed(p.character) * p.speedMul;
      if (p.healT > 0) speed *= 0.5;
      if (p.chillT > 0) speed *= 0.62;
      if (w?.def.id === 'lmg') speed *= 0.9;
      const k = Math.min(1, dt * 20);
      p.vx += (mx * speed - p.vx) * k;
      p.vy += (my * speed - p.vy) * k;
    }
    p.x += (p.vx + p.kvx) * dt;
    p.y += (p.vy + p.kvy) * dt;
    p.kvx *= Math.exp(-dt * 8); p.kvy *= Math.exp(-dt * 8);
    this.grid.resolve(p, p.r, F_MOVE);
    for (const e of this.enemies) {
      const dx = p.x - e.x, dy = p.y - e.y, rr = p.r + e.r;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2), push = (rr - d) * 0.5;
        p.x += (dx / d) * push; p.y += (dy / d) * push;
        e.x -= (dx / d) * push; e.y -= (dy / d) * push;
      }
    }
    this.grid.resolve(p, p.r, F_MOVE);
    this.resolveIcewalls(p, p.r);
    p.x = clamp(p.x, p.r, this.map.w - p.r);
    p.y = clamp(p.y, p.r, this.map.h - p.r);

    const spd = Math.hypot(p.vx, p.vy);
    p.walk += spd * dt * 0.055;
    p.stepAcc += spd * dt;
    if (p.stepAcc > 52 && p.rollT <= 0) {
      p.stepAcc = 0;
      this.puff(p.x - (p.vx / (spd || 1)) * 8, p.y + 8, 1, 'rgba(214,196,160,0.35)', 4, 12, 0.45);
    }

    const firing = inp.firing();
    if (w && firing && p.rollT <= 0) {
      if (p.healT > 0) { p.healT = 0; p.healType = null; this.msg('治疗被打断', '#aaa'); }
      if (w.reloadT <= 0 && w.cd <= 0) {
        if (w.ammo > 0) this.playerFire(w);
        else { this.sfx.play('empty'); this.startReload(w); }
      }
    }
    if (w?.ammo === 0 && w.reloadT <= 0 && !firing) this.startReload(w);

    const z = this.map.zones.find((zz) => p.x >= zz.x && p.x < zz.x + zz.w && p.y >= zz.y && p.y < zz.y + zz.h);
    if (z && z.name !== this.zoneName) { this.zoneName = z.name; this.zoneT = 2.6; }
  }

  private aimAssist(a: number): number {
    const p = this.player;
    if (!this.input.touchMode) return a;
    const w = p.weapons[p.cur] ?? p.weapons[1];
    const bulletSpeed = w ? w.def.speed : 1200;
    let best = a, bestScore = Infinity;
    for (const e of this.enemies) {
      if (e.dead || e.visA < 0.4) continue;
      const dx = e.x - p.x, dy = e.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 900 || d < 30) continue;
      // Lead moving targets. Dampened so a sudden direction change does not throw the shot off.
      const t = d / bulletSpeed;
      const lx = e.x + e.vx * t * 0.72, ly = e.y + e.vy * t * 0.72;
      const ea = Math.atan2(ly - p.y, lx - p.x);
      const diff = Math.abs(angDiff(a, ea));
      if (diff > 0.46) continue;
      const score = diff + (d / 900) * 0.1;
      if (score < bestScore) { bestScore = score; best = ea; }
    }
    return best;
  }

  /** Nudge player bullets towards a nearby visible target. Only on touch devices. */
  private bulletMagnetism(b: Bullet) {
    const ba = Math.atan2(b.vy, b.vx);
    let best: Enemy | null = null, bestDiff = 0.2;
    for (const e of this.enemies) {
      if (e.dead || e.visA < 0.4) continue;
      const dx = e.x - b.x, dy = e.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d > 460 || d < 45) continue;
      const diff = Math.abs(angDiff(ba, Math.atan2(dy, dx)));
      if (diff < bestDiff) { bestDiff = diff; best = e; }
    }
    if (!best) return;
    const target = Math.atan2(best.y - b.y, best.x - b.x);
    const turn = clamp(angDiff(ba, target), -0.055, 0.055);
    const na = ba + turn;
    const speed = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(na) * speed;
    b.vy = Math.sin(na) * speed;
  }

  private dropFromBag(index: number) {
    if (this.mode !== 'raid' || this.ended) return;
    const p = this.player;
    const item = p.backpack[index];
    if (!item) return;
    // Tapping gear equips it; tapping anything else drops it.
    if (item.def.kind === 'weapon' || item.def.kind === 'armor') {
      this.equipFromBag(index);
      return;
    }
    p.backpack.splice(index, 1);
    this.sfx.play('ui');
    this.msg(`已丢弃 ${item.def.name}（¥${fmtMoney(item.def.value)}）`, '#ffb37a');
  }

  private dropLowestValue() {
    if (this.mode !== 'raid' || this.ended) return;
    const p = this.player;
    if (!p.backpack.length) return;
    let mi = 0;
    for (let i = 1; i < p.backpack.length; i++) {
      if (p.backpack[i].def.value < p.backpack[mi].def.value) mi = i;
    }
    this.dropFromBag(mi);
  }

  /** Equip a weapon/armour item straight from the bag; the old gear goes back into the bag. */
  private equipFromBag(index: number, activeSlot?: number) {
    if (this.mode === 'demo' || this.ended) return;
    const p = this.player;
    const it = p.backpack[index];
    if (!it) return;
    const d = it.def;
    if (d.kind === 'weapon' && d.weapon) {
      const slot = activeSlot ?? (p.weapons[0] ? 0 : 1);
      const old = p.weapons[slot];
      p.weapons[slot] = it.storedWeapon ?? this.makeWeapon(d.weapon);
      p.cur = slot;
      p.backpack.splice(index, 1);
      if (old) p.backpack.push({ ...asLoot(weaponItem(old.def.id)), storedWeapon: old });
      this.sfx.play('swap');
      this.msg(`已装备 ${WEAPONS[d.weapon].name}`, '#ffd98a');
      return;
    }
    if (d.kind === 'armor') {
      const armor = characterArmor(p.character, d.armor ?? 0);
      const oldArmor = p.armorMax;
      p.armorMax = armor;
      p.armor = armor;
      // Return the replaced armour to the bag so warehouse gear can be recovered.
      if (oldArmor > 0) {
        const oldItem = ARMORS.find((a) => characterArmor(p.character, a.armor ?? 0) === oldArmor);
        if (oldItem) this.toBackpack(asLoot(oldItem));
      }
      p.backpack.splice(index, 1);
      this.sfx.play('shield');
      this.msg(`已装备 ${d.name}`, '#9ec5ff');
    }
  }

  private swapWeapon(slot: number) {
    const p = this.player;
    if (slot === p.cur || !p.weapons[slot]) return;
    const cur = p.weapons[p.cur];
    if (cur) cur.reloadT = 0;
    p.cur = slot;
    const w = p.weapons[slot]!;
    w.cd = Math.max(w.cd, 0.25);
    this.sfx.play('swap');
    this.text(p.x, p.y - 30, w.def.name, '#e8e4d8', 13);
  }

  private updateWeaponTimer(w: WeaponInst, dt: number) {
    w.cd -= dt;
    if (w.reloadT > 0) {
      w.reloadT -= dt;
      if (w.reloadT <= 0) { w.ammo = w.def.mag; this.sfx.play('reloadEnd'); }
    }
  }

  private startReload(w: WeaponInst) {
    if (w.reloadT > 0 || w.ammo >= w.def.mag) return;
    const trait = this.player.character.trait;
    w.reloadT = w.def.reload * (trait.type === 'reloadSpeed' ? 1 - trait.value : 1);
    this.sfx.play('reload');
  }

  private startHeal() {
    const p = this.player;
    if (p.healT > 0 || p.rollT > 0) return;
    if (p.hp >= p.maxHp) { this.msg('生命值已满', '#aaa'); return; }
    if (p.medkits > 0 && (p.hp < 55 || p.bandages === 0)) { p.healType = 'medkit'; p.healDur = 2.2; }
    else if (p.bandages > 0) { p.healType = 'bandage'; p.healDur = 1.4; }
    else { this.msg('没有医疗物资', '#aaa'); return; }
    p.healT = p.healDur;
    this.sfx.play('reload');
  }

  private finishHeal() {
    const p = this.player;
    if (!p.healType) return;
    const amt = p.healType === 'medkit' ? 90 : 40;
    if (p.healType === 'medkit') p.medkits--; else p.bandages--;
    p.hp = Math.min(p.maxHp, p.hp + amt);
    p.healType = null;
    this.text(p.x, p.y - 30, `+${amt}`, '#6dff9e', 20, true);
    for (let i = 0; i < 12; i++) {
      const q = this.P(P_STAR, p.x + rand(-16, 16), p.y + rand(-10, 16), rand(-20, 20), rand(-90, -40), 0.8, 3 + Math.random() * 2, '#6dff9e');
      if (q) q.vr = 3;
    }
    this.sfx.play('heal');
  }

  /** Cycle to the next throwable that is actually in the bag. */
  cycleThrowable() {
    const p = this.player;
    if (!p.throwables[p.selectedThrowable]) this.selectedThrowableFallback();
    const start = THROWABLE_IDS.indexOf(p.selectedThrowable);
    for (let i = 1; i <= THROWABLE_IDS.length; i++) {
      const id = THROWABLE_IDS[(start + i) % THROWABLE_IDS.length];
      if (p.throwables[id] > 0) {
        p.selectedThrowable = id;
        this.msg(`切换至 ${THROWABLES[id].name} ×${p.throwables[id]}`, THROWABLES[id].color);
        this.sfx.play('ui');
        return;
      }
    }
    this.msg('没有投掷物', '#aaa');
  }

  private selectedThrowableFallback() {
    const p = this.player;
    p.selectedThrowable = THROWABLE_IDS.find((id) => p.throwables[id] > 0) ?? 'grenade';
  }

  private throwGrenade() {
    const p = this.player;
    if (p.rollT > 0) return;
    if (!p.throwables[p.selectedThrowable]) this.selectedThrowableFallback();
    const kind = p.selectedThrowable;
    if (p.throwables[kind] <= 0) { this.msg('没有投掷物', '#aaa'); return; }
    p.throwables[kind]--;
    const def = THROWABLES[kind];
    let tx: number, ty: number;
    if (!this.input.touchMode) {
      const w = this.screenToWorld(this.input.mouseX, this.input.mouseY);
      tx = w.x; ty = w.y;
    } else {
      tx = p.x + Math.cos(p.aim) * 330; ty = p.y + Math.sin(p.aim) * 330;
    }
    let dx = tx - p.x, dy = ty - p.y;
    let d = Math.hypot(dx, dy);
    if (d < 60) { dx = Math.cos(p.aim) * 60; dy = Math.sin(p.aim) * 60; d = 60; }
    if (d > 480) { dx *= 480 / d; dy *= 480 / d; d = 480; }
    const T = 0.5 + d / 1500;
    this.grenades.push({
      x: p.x + Math.cos(p.aim) * 16, y: p.y + Math.sin(p.aim) * 16, z: 14,
      vx: (dx / T) * 0.9, vy: (dy / T) * 0.9, vz: (900 * T) / 2,
      fuse: def.fuse, spin: 0, kind,
    });
    this.msg(`投出 ${def.name}`, def.color);
    this.sfx.play('throw');
  }

  private enemyThrowEgg(e: Enemy, tx: number, ty: number) {
    let dx = tx - e.x, dy = ty - e.y;
    let d = Math.hypot(dx, dy);
    if (d > 460) { dx *= 460 / d; dy *= 460 / d; d = 460; }
    const T = 0.55 + d / 1400;
    this.grenades.push({
      x: e.x + Math.cos(e.aim) * 14, y: e.y + Math.sin(e.aim) * 14,
      z: 12, vx: (dx / T) * 0.9, vy: (dy / T) * 0.9, vz: (820 * T) / 2,
      fuse: 1.45, spin: 0, kind: 'grenade', egg: true,
    });
    this.sfx.play('throw');
    this.text(e.x, e.y - 30, '鸡蛋！', '#ffe9a8', 14);
  }

  private playerFire(w: WeaponInst, vehicle?: Vehicle) {
    const p = this.player, d = w.def;
    let cargoIndex = -1;
    if (d.lootAmmo) {
      for (const [index, item] of p.backpack.entries()) {
        if (item.def.kind === 'loot' && (cargoIndex < 0 || item.def.value < p.backpack[cargoIndex].def.value)) cargoIndex = index;
      }
      if (cargoIndex < 0) {
        w.cd = 1 / d.rate;
        this.msg('背包没有可发射的垃圾', '#ffd166');
        return;
      }
    }
    // Overload bolt: a jam skips the shot but still burns the trigger cooldown.
    if (d.jamChance && Math.random() < d.jamChance) {
      w.cd = 1 / d.rate;
      this.text(p.x, p.y - 34, '卡壳!', '#ff8a5c', 14, true);
      this.sfx.play('armor');
      return;
    }
    const cargo = cargoIndex < 0 ? undefined : p.backpack.splice(cargoIndex, 1)[0].def;
    w.ammo--;
    w.cd = 1 / d.rate;
    const passive = weaponPassive(d.id);
    const bonus = characterWeaponBonus(p.character, d.id);
    const shape = weaponProjectile(d.id);
    const { rate: critRate, mult: critMul } = weaponCritical(passive);
    const baseDamage = cargo ? lootShotDamage(cargo.value, bonus.damage * d.dmg / WEAPONS[d.id].dmg) : d.dmg * bonus.damage;
    const moving = vehicle ? VEHICLES[vehicle.kind].speed * vehicle.throttle > 60 : Math.hypot(p.vx, p.vy) > 60;
    const spread = d.spread * (moving ? 1.3 : 1) + p.bloom;
    if (d.pellets === 1) p.bloom = Math.min(p.bloom + d.spread * 0.22, d.spread * 1.6);
    const ca = Math.cos(p.aim), sa = Math.sin(p.aim);
    const F = vehicle ? VEHICLES[vehicle.kind].radius * .72 : p.r * 0.6 + d.len + 4;
    const S = p.r * 0.3 + 2.5;
    const z = vehicle ? VEHICLES[vehicle.kind].height + 8 : undefined;
    const muzzleDx = ca * F - sa * S, muzzleDy = sa * F + ca * S;
    const muzzleT = this.grid.raycast(p.x, p.y, p.x + muzzleDx, p.y + muzzleDy, F_BULLET, this.hit)
      ? this.hit.t : 1;
    const mx = p.x + muzzleDx * muzzleT, my = p.y + muzzleDy * muzzleT;
    // Sweep from the player to catch anything between the player and the visual muzzle.
    for (let i = 0; i < d.pellets; i++) {
      const a = p.aim + (Math.random() + Math.random() - 1) * spread;
      const sp = d.speed * (d.pellets > 1 ? 0.85 + Math.random() * 0.3 : 1);
      const crit = !cargo && Math.random() < critRate;
      this.bullets.push({
        x: p.x, y: p.y, ox: p.x, oy: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        dmg: baseDamage * (crit ? critMul : 1), life: d.range / sp, from: 0, pierce: d.pierce,
        src: null, w: cargo || EXPLOSIVE_WEAPONS.has(d.id) ? 5 : d.pellets > 1 ? 1.7 : passive === 'sniper' ? 3.4 : 2.3, crit, shape, vehicle, z,
        cargo, color: cargo && RARITY_COLORS[cargo.rarity],
        chill: CHILL_WEAPONS.has(d.id), effects: WEAPON_HIT_EFFECTS[d.id], explosive: EXPLOSIVE_WEAPONS.has(d.id),
        bossCritCap: passive === 'sniper' || passive === 'marksman',
        blastR: d.blast ? d.blast.radius * bonus.blastRadius : undefined, blastDmg: d.blast ? d.blast.dmg * (crit ? critMul : 1) : undefined,
        antiArmor: d.antiArmor,
        shotgun: passive === 'shotgun', closeDamage: bonus.closeDamage, suppress: passive === 'mg', combo: d.combo,
      });
    }
    this.stats.shots++;
    p.kick = d.kick;
    this.cam.kx -= ca * d.kick * 0.7; this.cam.ky -= sa * d.kick * 0.7;
    this.addTrauma(d.shake * 0.2);
    if (d.kick > 6) { p.kvx -= ca * d.kick * 16; p.kvy -= sa * d.kick * 16; }
    this.lights.push({ x: mx, y: my, r: 80 + d.kick * 7, color: '#ffcf7a', life: 0.06, max: 0.06 });
    const m = this.P(P_MUZZLE, mx, my, 0, 0, 0.05, 9 + d.kick * 1.4, '#fff3c4');
    if (m) { m.rot = p.aim; if (z !== undefined) m.z = z; }
    const ex = p.x + ca * 6 - sa * (S + 3), ey = p.y + sa * 6 + ca * (S + 3);
    const cs = this.P(P_CASING, ex, ey, -sa * rand(70, 130) + ca * rand(-20, 20), ca * rand(70, 130) + sa * rand(-20, 20), 2.2, 2.4, d.pellets > 1 ? '#c8402a' : '#e2b04a');
    if (cs) { cs.z = 10; cs.vz = rand(120, 200); cs.vr = rand(-20, 20); cs.rot = Math.random() * TAU; }
    const sm = this.P(P_SMOKE, mx, my, ca * 30, sa * 30, 0.5, 4, 'rgba(220,220,220,0.25)');
    if (sm) { sm.grow = 18; sm.drag = 3; }
    this.sfx.play(d.sound);
    this.makeNoise(p.x, p.y, d.noise);
  }

  private makeNoise(x: number, y: number, radius: number) {
    for (const e of this.enemies) {
      if (e.state !== 'idle') continue;
      if (Math.hypot(e.x - x, e.y - y) > radius) continue;
      e.state = 'search';
      e.huntT = 7;
      e.lastX = x; e.lastY = y;
      e.qT = 1.4;
    }
  }

  private impact(x: number, y: number, nx: number, ny: number, s?: Solid | null) {
    const dir = Math.atan2(ny, nx);
    const color = s?.kind === 'tree' || s?.kind === 'container' || s?.kind === 'hay'
      ? '#81603b' : s?.kind === 'sandbag' ? '#90794d' : '#696359';
    for (let i = 0; i < 3; i++) {
      const angle = dir + rand(-.75,.75), speed = rand(24,64);
      const chip = this.P(P_DEBRIS, x + nx, y + ny, Math.cos(angle)*speed, Math.sin(angle)*speed,
        rand(.09,.17), rand(1.1,2.4), color);
      if (chip) { chip.z = 8; chip.vz = 25; chip.drag = 6; }
    }
  }

  // ---------------------------------------------------------------- damage & death
  private criticalImpact(x: number, y: number, angle: number) {
    const ring = this.P(P_RING, x, y, 0, 0, .23, 10, PROJECTILE_EDGE);
    if (ring) ring.grow = 115;
    this.sparks(x, y, 7, PROJECTILE_CORE, angle, TAU, 270);
  }

  damageEnemy(e: Enemy, dmg: number, nx: number, ny: number, crit: boolean, hx: number, hy: number,
    explosive = false, antiArmor = 0, source: 'weapon' | 'ram' = 'weapon', killSource?: KillSource) {
    if (e.dead) return;
    if (source !== 'ram' && e.special === 'stun') dmg *= 1.5;
    if (killSource && 'cargo' in killSource && killSource.cargo) dmg = Math.min(dmg, LOOT_DAMAGE_CAP);
    if (e.def.boss && crit && killSource && 'bossCritCap' in killSource && killSource.bossCritCap) {
      dmg = Math.min(dmg, e.maxHp * BOSS_CRIT_CAP);
    }
    let hpd = dmg;
    let armorHit = false;
    if (source !== 'ram' && e.armor > 0) {
      // Shield duck: only the front (facing) side is protected. nx,ny is the
      // bullet travel direction; a hit from the front opposes the facing vector.
      let eff = 0.6;
      let backHit = false;
      if (e.def.frontArmor && !explosive) {
        const facingX = Math.cos(e.aim), facingY = Math.sin(e.aim);
        const front = -(nx * facingX + ny * facingY); // >0 when shot in the face
        if (front > 0.15) eff = 0.85;      // heavy frontal protection
        else { eff = 0.05; backHit = true; } // soft from the side/back
      }
      eff *= 1 - antiArmor;
      const absorb = Math.min(e.armor, dmg * eff);
      e.armor -= absorb;
      hpd = dmg - absorb;
      armorHit = absorb > 0;
      if (backHit) this.text(hx, hy - 12, '背刺!', '#ff6b6b', 15, true);
      else if (armorHit && e.def.frontArmor) this.text(hx, hy - 12, '格挡', '#9cc8ff', 13);
      if (e.armor <= 0 && e.armorMax > 0) { this.sfx.play('shield', e.x, e.y); this.text(e.x, e.y - 34, '破甲!', '#7fb2ff', 15); }
    }
    e.hp -= hpd;
    e.flash = 0.09;
    e.hurtT = 2.5;
    const kb = ((explosive ? 3 : 1) * Math.min(260, dmg * 7)) / (e.def.boss ? 5 : 1);
    e.kvx += nx * kb; e.kvy += ny * kb;
    if (crit) this.criticalImpact(hx, hy, Math.atan2(ny, nx));
    this.damageText(e, e.x, e.y - e.r - 14, dmg, crit, armorHit);
    this.feathers(hx, hy, crit ? 5 : 3, FEATHER_COLORS[e.type], nx, ny, 0.8);
    if (armorHit) this.sparks(hx, hy, 3, '#9cc8ff', Math.atan2(-ny, -nx), 2, 200);
    this.hitmark.t = 0.14;
    this.hitmark.kill = false;
    this.sfx.play(crit ? 'crit' : armorHit ? 'armor' : 'hit');
    if (e.state === 'idle' || e.state === 'search' || e.state === 'hunt') {
      e.state = 'react';
      e.reactT = Math.min(0.22, e.def.reaction);
      e.alertT = 1.2;
      e.lastX = this.player.x; e.lastY = this.player.y;
      this.sfx.play(e.type === 'chicken' ? 'cluck' : e.def.boss ? 'honk' : 'quack', e.x, e.y, 0.8);
    }
    if (e.def.boss) this.engageBoss(e);
    if (e.hp > 0 && killSource && 'effects' in killSource && killSource.effects) this.applyWeaponEffects(e, killSource, hx, hy);
    this.finishEnemyDamage(e, nx, ny, killSource);
  }

  private applyWeaponEffects(e: Enemy, bullet: Bullet, x: number, y: number) {
    const burn = bullet.effects?.burn, rad = bullet.effects?.rad;
    if (burn && burn.dps >= (e.burnHit?.effects?.burn?.dps ?? 0)) {
      if (e.burnT <= 0) this.text(x, y - 24, '灼烧', BURN_COLOR, 13);
      e.burnT = burn.duration;
      e.burnHit = bullet;
    }
    if (rad && rad.dps >= (e.radHit?.effects?.rad?.dps ?? 0)) {
      if (e.radT <= 0) this.text(x, y - 38, '辐射', RAD_COLOR, 13);
      e.radT = rad.duration;
      e.radHit = bullet;
    }
  }

  private finishEnemyDamage(e: Enemy, nx: number, ny: number, killSource?: KillSource) {
    if (e.hp <= 0) this.killEnemy(e, nx, ny, killSource);
    else if (e.def.encounter && e.phase === 0 && e.hp <= e.maxHp * e.def.encounter.phaseAt) {
      e.phase = 1;
      e.honkCd = Math.min(e.honkCd, 1.5);
      e.chargeCd = Math.min(e.chargeCd, 1.5);
      this.banner = { text: `${e.def.name} · 第二阶段`, sub: e.def.encounter.phaseWarning, color: '#ff8a5c', t: 0, dur: 2.4 };
      this.sfx.play('alarm');
    }
  }

  private bossSkill(e: Enemy): BossSkillKind {
    const enc = e.def.encounter;
    if (e.castSkill) return e.castSkill;
    const cycle = enc?.phaseCycles?.[e.phase] ?? enc?.skillCycle; return cycle?.[e.castCount % cycle.length] ?? enc?.skill ?? 'slam';
  }

  private spawnGauntletStage() {
    const stage = this.map.gauntlet?.[this.gauntletStage];
    if (!stage) return;
    for (const spot of this.map.enemySpots) {
      if (stage.bosses.includes(spot.type)) this.gauntletBossIds.add(this.spawnEnemy(spot.type, spot.x, spot.y).id);
    }
    for (const guard of stage.guards) this.spawnEnemy(guard.type, guard.x, guard.y);
    for (const spot of this.map.vehicleSpots ?? []) {
      if (spot.guardStage === this.gauntletStage) this.spawnVehicle(spot, isMainBattleTank(spot.kind) ? 105 : undefined);
    }
  }

  private advanceGauntlet(e: Enemy): string | undefined {
    const stages = this.map.gauntlet;
    if (!stages || !this.gauntletBossIds.delete(e.id)) return;
    if (this.gauntletBossIds.size) return '击败另一位首领才会解除王家封印';
    for (const gate of this.map.solids) {
      if (gate.kind === 'raid_gate' && gate.v === this.gauntletStage) gate.dead = true;
    }
    this.gauntletStage++;
    this.nav = new Nav(this.map.w, this.map.h, this.grid);
    this.nav.compute(this.player.x, this.player.y);
    if (this.gauntletStage < stages.length) {
      this.spawnGauntletStage();
      const next = stages[this.gauntletStage];
      return `下一站：${next.name} · ${next.direction}`;
    }
    this.extracts = this.map.extractions.map(exit => ({ ...exit }));
    return '王家宝库、御花园和撤离点已开放';
  }

  private engageBoss(e: Enemy) {
    this.boss = e;
    // Each boss of a dual encounter receives its own entrance warning.
    if (this.engagedBossIds.has(e.id)) return;
    this.engagedBossIds.add(e.id);
    if (this.gauntletBossIds.has(e.id)) {
      const reinforcements = this.map.gauntlet?.[this.gauntletStage]?.reinforcements[e.type];
      for (const unit of reinforcements ?? []) this.spawnHunter(unit.type, unit.x, unit.y);
    }
    this.bossSeen = true;
    const skill = this.bossSkill(e);
    const bossColor = e.def.encounter?.ringColor
      ?? (skill === 'charge' ? '#ff5a4a' : skill === 'slam' ? '#ffe06a' : skill === 'summon' ? '#b4ff8c' : '#ff8a1e');
    const others = this.enemies.filter((o) => o !== e && o.def.boss && !o.dead).length;
    this.banner = {
      text: others ? `${e.def.name} 出现了！双首领战` : `${e.def.name} 出现了！`,
      sub: e.def.encounter?.warning ?? '注意首领技能预警', color: bossColor, t: 0, dur: 2.8,
    };
    this.sfx.play('alarm');
  }

  private showCombatBanner(kind: CombatBanner['kind'], text: string, sub: string, points: number) {
    const current = this.combatBanner;
    if (current?.kind === 'streak') this.combatBanners.shift();
    else if (current && kind === 'streak') return;
    this.combatBanners.push({ kind, text, sub, points, t: 0, dur: kind === 'streak' || kind === 'source' ? 1.85 : 2.65 });
  }

  /**
   * 大尺度击杀横幅：只给值得"爽一下"的事件，避免每一枪都占屏。
   * 同一波里价值更高的一条留下（一雷多杀 > 一枪多杀 > 长连杀）。
   */
  private showKillBanner(kind: CombatBanner['kind'], text: string, sub: string, points: number) {
    const cur = this.killBanner;
    if (cur && cur.t < 0.5 && cur.kind === kind && points <= cur.points) return;
    this.killBanner = { kind, text, sub, points, t: 0, dur: kind === 'boss' ? 2.2 : 1.75 };
    // 系统横幅（开局/阵亡/撤离/首领登场）占主位时，降级成顶部小条，两者不同时抢中心
    if (this.banner) this.showCombatBanner(kind, text, sub, points);
  }

  private settleSourceKills(final = false) {
    for (const [source, kills] of this.sourceKills) {
      const grenade = 'fuse' in source;
      if (!final) {
        const active = grenade ? this.fires.some(f => f.throwable === source)
          : this.bullets.includes(source) || this.booms.some(b => b.bullet === source);
        if (active) continue;
      }
      this.sourceKills.delete(source);
      if (kills < 2) continue;
      const points = kills * (grenade ? 150 : 120);
      this.stats.killScore += points;
      this.showKillBanner('source', `${grenade ? '一雷' : '一枪'} ${kills} 杀`, '', points);
    }
  }

  private killEnemy(e: Enemy, nx: number, ny: number, source?: KillSource) {
    const sourceCount = source ? (this.sourceKills.get(source) ?? 0) + 1 : 0;
    if (source && this.mode !== 'demo' && !this.endSent) this.sourceKills.set(source, sourceCount);
    e.dead = true;
    this.stats.kills++;
    this.stats.killScore += e.def.score;
    this.stats.killsBy[e.type] = (this.stats.killsBy[e.type] || 0) + 1;
    this.msg(this.mode === 'range' ? `击杀 ${e.def.name}` : `击杀 ${e.def.name}  +${e.def.score}`, '#ffd23f');
    if (this.training) {
      if (this.tutorialStage === 0 && e.type === 'chicken') this.tutorialChickenKilled(2);
      else if (this.tutorialStage === 2 && e.type === 'bandit') this.tutorialBanditKilled(2, 3);
      else if (this.tutorialStage === 5 && e.type === 'bandit') this.tutorialBanditKilled(2, 6);
    }
    if (this.realT - this.lastKillT < 3) this.streak++; else this.streak = 1;
    this.lastKillT = this.realT;
    let streakBonus = 0;
    if (this.streak >= 2 && this.mode !== 'demo') {
      const names = ['', '', '双杀', '三杀', '四杀', '五杀'];
      const nm = this.streak < names.length ? names[this.streak] : '暴走';
      streakBonus = 150 * this.streak;
      this.stats.killScore += streakBonus;
      if (!e.def.boss && sourceCount < 2) {
        // 三杀起才升格成大横幅；双杀仍然只走顶部小条，避免连续小杀也占中心
        if (this.streak >= 3) this.showKillBanner('streak', nm, '', streakBonus);
        else this.showCombatBanner('streak', nm, `连杀 ×${this.streak}`, streakBonus);
      }
      this.addTrauma(0.1);
      this.sfx.play('r2');
    }
    this.feathers(e.x, e.y, e.def.boss ? 60 : e.type === 'chicken' ? 14 : 22, FEATHER_COLORS[e.type], nx * 0.4, ny * 0.4, e.def.boss ? 1.6 : 1.1);
    const ring = this.P(P_RING, e.x, e.y, 0, 0, 0.28, e.r, 'rgba(141,114,69,0.42)');
    if (ring) ring.grow = 160;
    this.puff(e.x, e.y, 5, 'rgba(240,236,225,0.55)', 9, 70, 0.7);
    this.hitmark.t = 0.28;
    this.hitmark.kill = true;
    this.sfx.play('kill');
    this.hitstop = e.def.boss ? 0.22 : 0.045;
    this.addTrauma(e.def.boss ? 0.75 : 0.18);
    if (this.mode !== 'range') {
      const items = this.rollBody(e);
      this.containers.push({ id: this.nextId++, type: 'body', name: `${e.def.name}的遗体`, x: e.x, y: e.y, w: e.r * 2, h: e.r * 2, items, revealed: 0, body: true, etype: e.type, angle: Math.atan2(ny, nx), open: 0, shake: 0 });
    }
    if (e.def.boss) {
      const stageMessage = this.advanceGauntlet(e);
      if (this.boss?.id === e.id) {
        this.boss = this.enemies.find((o) => o.def.boss && !o.dead && o.id !== e.id &&
          (!this.map.gauntlet || this.engagedBossIds.has(o.id))) ?? null;
      }
      const bossesLeft = this.enemies.filter((o) => o.def.boss && !o.dead).length;
      this.showKillBanner('boss', '首领击倒', e.def.name, e.def.score + streakBonus);
      this.msg(stageMessage ?? (bossesLeft ? `还有 ${bossesLeft} 名首领存活` : '搜刮它的遗体获取顶级物资'), '#ffb93b');
      this.slowT = 0.9; this.slowScale = 0.3;
      this.flash = { t: 0.35, color: '255,220,120' };
      this.lights.push({ x: e.x, y: e.y, r: 420, color: '#ffb93b', life: 0.6, max: 0.6 });
    }
  }

  damagePlayer(dmg: number, sx: number, sy: number) {
    if (this.activeVehicle) return;
    const p = this.player;
    if (p.dead || this.ended || p.armorInvuln > 0) return;
    if (p.rollT > 0) {
      if (this.dodgeT <= 0) { this.dodgeT = 0.5; this.text(p.x, p.y - 28, '闪避', '#cfe8ff', 14); }
      return;
    }
    p.noHitT = 4;
    let hpd = dmg;
    if (p.armor > 0) {
      const absorb = Math.min(p.armor, dmg * p.armorAbsorb);
      p.armor -= absorb;
      hpd = dmg - absorb;
      if (p.armor <= 0) {
        p.armor = 0;
        this.msg('护甲已损坏！', '#7fb2ff');
        this.text(p.x, p.y - 34, '护甲碎裂', '#9ec5ff', 15);
        if (p.armorAegis > 0 && p.armorAegisCd <= 0) {
          p.armorInvuln = p.armorAegis;
          p.armorAegisCd = 10;
          this.text(p.x, p.y - 52, '应急护盾！', '#b9f0ff', 18, true);
          this.msg('破甲应急护盾启动 · 1.2 秒免疫', '#b9f0ff');
        }
        this.sfx.play('shield');
      }
    }
    p.hp -= hpd;
    p.hurtT = 0.3;
    p.flash = 0.08;
    this.addTrauma(0.2 + Math.min(0.3, dmg * 0.012));
    this.dmgInds.push({ ang: Math.atan2(sy - p.y, sx - p.x), t: 1 });
    if (this.dmgInds.length > 6) this.dmgInds.shift();
    this.feathers(p.x, p.y, 3, p.character.feathers, p.x - sx, p.y - sy, 0.7);
    this.sfx.play('hurt');
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      this.bagOpen = false;
      this.input.bagOpen = false;
      this.ended = true;
      this.outcome = 'dead';
      this.endT = 0;
      this.search = null;
      this.slowT = 1.5; this.slowScale = 0.3;
      this.feathers(p.x, p.y, 45, p.character.feathers, 0, 0, 1.4);
      this.sfx.play('death');
      this.banner = { text: '阵亡', sub: this.mode === 'range' ? '靶场练习结束' : '背包物资全部丢失', color: '#ff4f4f', t: 0, dur: 3 };
      this.addTrauma(0.8);
      this.flash = { t: 0.4, color: '255,40,40' };
    }
  }

  private finish(outcome: Outcome) {
    if (this.ended) return;
    this.bagOpen = false;
    this.input.bagOpen = false;
    this.ended = true;
    this.outcome = outcome;
    this.endT = 0;
    this.search = null;
    const p = this.player;
    if (outcome === 'extract') {
      // Capture the challenge conditions before the extraction celebration plays out.
      const bossKills = Object.entries(this.stats.killsBy).reduce((total, [type, count]) => total + (ENEMIES[type as EnemyType]?.boss ? count : 0), 0);
      this.extractionResult = { healthRatio: p.hp / p.maxHp, kills: this.stats.kills, bossKills };
      const celebrations = p.weapons[p.cur] ? ARMED_CELEBRATIONS : UNARMED_CELEBRATIONS;
      this.extractCelebration = celebrations[randInt(0, celebrations.length - 1)];
      this.sfx.play('extract');
      this.banner = { text: '撤离成功', sub: `带出物资 ¥${fmtMoney(this.lootValue)}`, color: '#6dff9e', t: 0, dur: 3 };
      this.flash = { t: 0.45, color: '160,255,200' };
      for (let i = 0; i < 50; i++) {
        const a = Math.random() * TAU, sp = rand(80, 320);
        const q = this.P(P_STAR, p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp - 60, rand(0.8, 1.6), rand(3, 6), RARITY_COLORS[randInt(1, 5)]);
        if (q) { q.drag = 2; q.vr = rand(-6, 6); }
      }
    } else {
      this.sfx.play('death');
      this.banner = { text: '未能撤离', sub: '行动时间耗尽 · 失踪', color: '#9aa3ad', t: 0, dur: 3 };
      p.dead = true;
    }
  }

  private buildResult(): RaidResult {
    const p = this.player;
    const items: ResultItem[] = p.backpack
      .map((it) => ({ name: it.def.name, icon: it.def.icon, rarity: it.def.rarity, value: it.def.value }))
      .sort((a, b) => b.value - a.value || b.rarity - a.rarity);
    const value = items.reduce((s, i) => s + i.value, 0);
    const gear = this.warehouseGear ? p.backpack.filter((it) => gearDef(it.def.id)) : [];
    // Supplies found in the field go back into the warehouse stock, not straight into cash.
    const foundSupplies = normalizeSupplies({
      bandages: p.backpack.filter((it) => it.def.kind === 'bandage').length,
      medkits: p.backpack.filter((it) => it.def.kind === 'medkit').length,
      throwables: Object.fromEntries(THROWABLE_IDS.map((id) => [
        id, p.backpack.filter((it) => it.def.throwable === id).length,
      ])),
    });
    const supplyValue = p.backpack.filter((it) => ['bandage', 'medkit', 'grenade'].includes(it.def.kind))
      .reduce((sum, it) => sum + it.def.value, 0);
    const cashValue = value - gear.reduce((sum, it) => sum + it.def.value, 0) - supplyValue;
    const extracted = this.outcome === 'extract';
    const score = this.mode === 'range' ? 0 : extracted ? value + this.stats.killScore : Math.floor(this.stats.killScore * 0.3);
    const usedSupplies = this.warehouseGear ? normalizeConsumables({
      bandages: this.kit.bandages, medkits: this.kit.medkits, throwables: this.kit.throwables,
    }) : normalizeConsumables({});
    return {
      mode: this.mode === 'range' ? 'range' : 'raid', training: this.training, mapId: this.mapId, characterId: p.character.id, outcome: this.outcome ?? 'dead', items, value, killScore: this.stats.killScore, kills: this.stats.kills,
      killsBy: { ...this.stats.killsBy }, time: this.t, score, kit: this.kit.id, kitCost: this.kit.cost, best: items[0] ?? null,
      cashValue, foundGear: gear.map((it) => ({ id: it.def.id, tuned: false })),
      usedGear: this.warehouseGear ? raidGearItems(this.warehouseGear) : [],
      foundSupplies, usedSupplies,
      extraction: this.extractionResult, startedWithoutGear: this.kit.id === EMPTY_LOADOUT.id,
    };
  }

  // ---------------------------------------------------------------- containers / loot
  private updateContainers(dt: number) {
    const p = this.player;
    if (p.dead) { this.search = null; this.nearC = null; return; }
    let best: Container | null = null, bd = 1e9;
    for (const c of this.containers) {
      if (c.shake > 0) c.shake -= dt;
      if (c.revealed >= c.items.length) continue;
      const d = this.contDist(c, p.x, p.y);
      if (d < 40 && d < bd) { bd = d; best = c; }
    }
    this.nearC = best;
    this.input.interactVisible = !!best && (!this.search || this.search.c !== best);
    if (this.input.consume('interact')) {
      if (best && (!this.search || this.search.c !== best)) this.openSearch(best);
      else if (this.search) this.search = null;
    }
    if (this.search) {
      const c = this.search.c;
      if (this.contDist(c, p.x, p.y) > 78) { this.search = null; return; }
      c.open = Math.min(1, c.open + dt * 5);
      if (c.revealed < c.items.length) {
        const it = c.items[c.revealed];
        const need = SEARCH_TIME[it.def.rarity] * (c.body ? 0.8 : 1);
        this.search.t += dt;
        this.search.tick -= dt;
        if (this.search.tick <= 0) { this.search.tick = 0.2; this.sfx.play('tick'); }
        if (this.search.t >= need) {
          this.search.t = 0;
          this.revealItem(c, it);
          c.revealed++;
          c.shake = 0.25;
        }
      }
    }
  }

  private openSearch(c: Container) {
    this.search = { c, t: 0, tick: 0 };
    this.sfx.play('open', c.x, c.y);
  }

  private toBackpack(it: LootItem): boolean {
    const p = this.player;
    if (p.backpack.length < p.capacity) {
      p.backpack.push(it);
      if (p.backpack.length === p.capacity) this.msg('背包已满 · 可以考虑撤离了', '#ffb93b');
      return true;
    }
    let mi = 0;
    for (let i = 1; i < p.backpack.length; i++) if (p.backpack[i].def.value < p.backpack[mi].def.value) mi = i;
    if (p.backpack[mi].def.value < it.def.value) {
      const old = p.backpack[mi];
      p.backpack[mi] = it;
      old.taken = false;
      this.msg(`背包已满，丢弃 ${old.def.name}`, '#aab');
      return true;
    }
    return false;
  }

  private revealItem(c: Container, it: LootItem) {
    const p = this.player, d = it.def, r = d.rarity;
    it.revealed = true;
    it.at = this.realT;
    let taken = true;
    let note = '';
    switch (d.kind) {
      case 'bandage':
        if (p.bandages < 5) { p.bandages++; note = '绷带 +1'; } else taken = this.toBackpack(it);
        break;
      case 'medkit':
        if (p.medkits < 3) { p.medkits++; note = '急救针 +1'; } else taken = this.toBackpack(it);
        break;
      case 'grenade': {
        const kind = d.throwable ?? 'grenade';
        const cap = kind === 'grenade' ? 4 : 3;
        if (p.throwables[kind] < cap) {
          p.throwables[kind]++;
          p.selectedThrowable = kind;
          note = `${THROWABLES[kind].name} +1`;
        } else taken = this.toBackpack(it);
        break;
      }
      case 'armor': {
        const armor = characterArmor(p.character, d.armor ?? 0);
        if (armor > p.armorMax || p.armor < armor * 0.5) {
          // Return the replaced armour to the bag (so borrowed warehouse gear is recoverable).
          if (p.armorMax > 0 && armor !== p.armorMax) {
            const oldItem = ARMORS.find((a) => characterArmor(p.character, a.armor ?? 0) === p.armorMax);
            if (oldItem) this.toBackpack(asLoot(oldItem));
          }
          p.armorMax = armor;
          p.armor = armor;
          note = `装备 ${d.name}`;
          this.sfx.play('shield');
        } else {
          taken = this.toBackpack(it);
          this.msg(`拾取 ${d.name} · 点背包可装备`, '#9ec5ff');
        }
        break;
      }
      case 'weapon': {
        const wd = WEAPONS[d.weapon ?? 'pistol'];
        const slot = p.weapons[0] ? 0 : 1;
        const cur = p.weapons[slot];
        if (!cur || wd.tier > cur.def.tier) {
          p.weapons[slot] = this.makeWeapon(wd.id);
          p.cur = slot;
          if (cur) this.toBackpack({ ...asLoot(weaponItem(cur.def.id)), storedWeapon: cur });
          note = `装备 ${wd.name}`;
          this.sfx.play('swap');
          this.msg(`获得新武器：${wd.name}`, RARITY_COLORS[wd.rarity]);
        } else {
          taken = this.toBackpack(it);
          this.msg(`拾取 ${wd.name} · 点背包可装备`, RARITY_COLORS[wd.rarity]);
        }
        break;
      }
      default:
        taken = this.toBackpack(it);
    }
    it.taken = taken;
    const label = note || `${d.name}  +${fmtMoney(d.value)}`;
    this.text(c.x, c.y - 26 - (c.revealed % 3) * 17, taken ? label : `${d.name} · 背包已满`, taken ? RARITY_COLORS[r] : '#888', r >= 4 ? 20 : 15, true);
    this.sfx.play('r' + r);
    const n = [0, 3, 7, 12, 24, 42][r];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = rand(40, 120 + r * 40);
      const q = this.P(P_STAR, c.x, c.y - 6, Math.cos(a) * sp, Math.sin(a) * sp - 40, rand(0.5, 1.1), rand(2.5, 3.5 + r * 0.6), RARITY_COLORS[r]);
      if (q) { q.drag = 2.5; q.vr = rand(-5, 5); }
    }
    if (r >= 3) this.lights.push({ x: c.x, y: c.y, r: 110 + r * 34, color: RARITY_COLORS[r], life: 0.55, max: 0.55 });
    if (r >= 4) {
      this.beams.push({ x: c.x, y: c.y, color: RARITY_COLORS[r], life: 2.4, max: 2.4 });
      this.addTrauma(0.22);
      this.msg(`发现${RARITY_NAMES[r]}物品：${d.name}！`, RARITY_COLORS[r]);
      const ring = this.P(P_RING, c.x, c.y, 0, 0, 0.5, 10, RARITY_COLORS[r]);
      if (ring) ring.grow = 220;
    }
    if (r === 5) {
      this.slowT = 0.7; this.slowScale = 0.25;
      this.banner = { text: '★ 大红出货 ★', sub: `${d.name} · ¥${fmtMoney(d.value)}`, color: '#ff4f4f', t: 0, dur: 3 };
      this.flash = { t: 0.5, color: '255,90,90' };
      this.addTrauma(0.45);
    }
    if (this.training) {
      // Allow stage 0 -> 2 if the player dashes past the chickens to the gun.
      if (d.kind === 'weapon' && (this.tutorialStage === 0 || this.tutorialStage === 1)) this.tutorialPickupWeapon();
      else if (d.kind !== 'weapon' && this.tutorialStage === 3) this.tutorialPickupSupply();
    }
  }

  // ---- tutorial beat helpers ------------------------------------------------
  private tutorialPickupWeapon() {
    this.tutorialStage = 2;
    this.tutorialKills = 0;
    this.banner = { text: '武器到手！', sub: '军械室附近出现鸭匪，开火击退它们', color: '#ffd23f', t: 0, dur: 3 };
    this.sfx.play('alarm');
    this.spawnHunter('bandit', 820, 300);
    this.spawnHunter('bandit', 820, 470);
  }

  private tutorialPickupSupply() {
    this.tutorialStage = 4;
    this.banner = { text: '补给到手', sub: '前往绿色撤离点，注意最后的埋伏', color: '#6dff9e', t: 0, dur: 3 };
  }

  /** Prevent dead-locks when the player loots crates out of order. */
  private checkTutorialProgress() {
    if (this.tutorialStage === 3) {
      const supply = this.containers.find((c) => !c.body && c.items.some((i) => i.def.id === 'battery'));
      if (supply && supply.items.every((i) => i.taken)) this.tutorialPickupSupply();
    }
  }

  private tutorialChickenKilled(needed: number) {
    this.tutorialKills++;
    if (this.tutorialKills < needed) { this.msg(`挡路的小鸡还剩 ${needed - this.tutorialKills}`, '#ffb37a'); return; }
    this.tutorialStage = 1;
    this.banner = { text: '通路打开', sub: '向右进入军械室，搜武器箱拿枪', color: '#ffd23f', t: 0, dur: 3 };
  }

  private tutorialBanditKilled(needed: number, nextStage: number) {
    this.tutorialKills++;
    if (this.tutorialKills < needed) { this.msg(`鸭匪还剩 ${needed - this.tutorialKills}`, '#ffb37a'); return; }
    this.tutorialStage = nextStage;
    if (nextStage === 3) {
      // Bandits drop weapons — teach the player to swap gear from the bag.
      const hasBetterGun = this.player.backpack.some((it) => it.def.kind === 'weapon');
      this.banner = {
        text: '鸭匪已清除',
        sub: hasBetterGun ? '它们掉了枪！点「背包」点带绿点的枪即可换装' : '搜第二个补给箱，然后前往撤离点',
        color: '#ffd23f', t: 0, dur: 4,
      };
      if (hasBetterGun) this.msg('提示：点背包 → 点绿色的枪 → 换上鸭匪的武器', '#8dffbb');
    } else if (nextStage === 6) {
      this.banner = { text: '埋伏击退！', sub: '留在撤离区内完成撤离', color: '#6dff9e', t: 0, dur: 3 };
    }
  }

  // ---------------------------------------------------------------- extraction & waves
  private updateExtraction(dt: number) {
    const p = this.player;
    if (p.dead) return;
    // Training: extraction is gated behind the tutorial beats.
    if (this.training && this.tutorialStage < 4) return;
    let inZ: ExtractZone | null = null;
    if (!this.activeVehicle?.flying && (this.activeVehicle?.altitude ?? 0) <= 1) {
      for (const z of this.extracts) if (Math.hypot(p.x - z.x, p.y - z.y) < z.r) inZ = z;
    }
    if (inZ) {
      if (this.exZone !== inZ) {
        this.exZone = inZ;
        this.exProg = 0;
        this.msg(`开始撤离：${inZ.name} · 坚守 ${EXTRACT_TIME} 秒`, '#6dff9e');
        if (this.training && this.tutorialStage === 4 && !this.tutorialWaveSpawned) {
          this.tutorialWaveSpawned = true;
          this.tutorialStage = 5;
          this.tutorialKills = 0;
          // Ambush squad spawns close to the extraction and charges immediately.
          this.spawnHunter('bandit', inZ.x - 150, inZ.y - 90);
          this.spawnHunter('bandit', inZ.x - 140, inZ.y + 100);
          this.banner = { text: '⚠ 撤离点遭伏击！', sub: '两名鸭匪已从近处扑来，击退它们', color: '#ff8a5c', t: 0, dur: 3 };
          this.sfx.play('alarm');
        } else if (!this.training && !this.exWaves.has(inZ.id)) {
          this.exWaves.add(inZ.id);
          if (this.spawnSquad(inZ.x, inZ.y, 2 + (this.t > 150 ? 1 : 0), 520, 850)) this.msg('⚠ 敌人正在逼近撤离点！', '#ff8a5c');
        }
      }
      // Training: hold progress until the ambush squad is cleared.
      if (this.training && this.tutorialStage < 6) return;
      const before = Math.floor(this.exProg);
      this.exProg += dt;
      if (Math.floor(this.exProg) !== before) this.sfx.beep(660 + Math.floor(this.exProg) * 110);
      if (this.exProg >= EXTRACT_TIME) this.finish('extract');
    } else if (this.exZone) {
      this.exZone = null;
      this.exProg = 0;
      this.msg('撤离中断！', '#ff8a5c');
    }
  }

  private updateWaves() {
    const p = this.player;
    if (p.dead) return;
    if (!this.map.gauntlet && this.waveT <= 0) {
      const frac = this.t / this.timeLimit;
      this.waveT = 56 - frac * 24 + Math.random() * 10;
      const n = 2 + (this.t > 120 ? 1 : 0) + (this.t > 240 ? 1 : 0);
      if (this.spawnSquad(p.x, p.y, n, 850, 1700)) {
        this.msg('⚠ 侦测到敌方小队进入战区', '#ff8a5c');
        this.sfx.play('alarm');
      }
    }
    if (!this.warned60 && this.timeLimit - this.t < 60) {
      this.warned60 = true;
      this.banner = { text: '剩余 60 秒', sub: '尽快前往撤离点！', color: '#ff6b5c', t: 0, dur: 2.4 };
      this.sfx.play('alarm');
    }
  }

  // ---------------------------------------------------------------- enemies
  private updateEnemies(dt: number) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) { this.enemies.splice(i, 1); continue; }
      this.updateEnemy(e, dt);
    }
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        const dx = a.x - b.x, dy = a.y - b.y, rr = a.r + b.r;
        if (Math.abs(dx) > rr || Math.abs(dy) > rr) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr && d2 > 0.01) {
          const d = Math.sqrt(d2), push = (rr - d) * 0.5;
          a.x += (dx / d) * push; a.y += (dy / d) * push;
          b.x -= (dx / d) * push; b.y -= (dy / d) * push;
        }
      }
    }
  }

  private wander(e: Enemy, dt: number, out: { x: number; y: number }) {
    e.wanderT -= dt;
    if (e.wanderT <= 0) {
      e.wanderT = 1.5 + Math.random() * 3;
      if (Math.random() < 0.35) { e.tx = e.x; e.ty = e.y; }
      else {
        for (let k = 0; k < 6; k++) {
          const a = Math.random() * TAU, d = 40 + Math.random() * 150;
          const x = e.homeX + Math.cos(a) * d, y = e.homeY + Math.sin(a) * d;
          if (this.nav.isOpen(x, y)) { e.tx = x; e.ty = y; break; }
        }
      }
    }
    const dx = e.tx - e.x, dy = e.ty - e.y;
    const d = Math.hypot(dx, dy);
    if (d > 10) {
      const sp = e.def.speed * (e.type === 'chicken' ? 0.35 : 0.4);
      out.x = (dx / d) * sp; out.y = (dy / d) * sp;
    } else { out.x = 0; out.y = 0; }
  }

  private flow(e: Enemy, speed: number, out: { x: number; y: number }) {
    if (this.nav.dir(e.x, e.y, this.fd)) { out.x = this.fd.x * speed; out.y = this.fd.y * speed; }
    else if (e.def.boss && Math.hypot(this.player.x - e.x, this.player.y - e.y) >= this.nav.cs * 1.5) {
      // Don't steer a large boss straight into a wall when the flow field has no next cell.
      // Nudge it back to the nearest navigable cell; the normal flow field then takes over.
      const open = this.nav.nearestOpen(e.x, e.y);
      const dx = open.x - e.x, dy = open.y - e.y, d = Math.hypot(dx, dy);
      if (d > 2) { out.x = (dx / d) * speed; out.y = (dy / d) * speed; }
      else { out.x = 0; out.y = 0; }
    }
    else {
      // No flow route (typically the player is across a lake). Head for the
      // closest walkable cell near the player instead of charging into the
      // shoreline and being pushed back every frame.
      const goal = this.nav.nearestOpen(this.player.x, this.player.y);
      let dx = goal.x - e.x, dy = goal.y - e.y, d = Math.hypot(dx, dy);
      if (d < 1) {
        dx = this.player.x - e.x; dy = this.player.y - e.y; d = Math.hypot(dx, dy) || 1;
      }
      const look = Math.min(56, d);
      if (this.nav.isOpen(e.x + (dx / d) * look, e.y + (dy / d) * look)) {
        out.x = (dx / d) * speed; out.y = (dy / d) * speed;
      } else { out.x = 0; out.y = 0; }
    }
  }

  private alertEnemy(e: Enemy) {
    e.state = 'react';
    e.reactT = e.def.reaction * (0.8 + Math.random() * 0.4);
    e.alertT = 1.2;
    this.sfx.play(e.type === 'chicken' ? 'cluck' : e.def.boss ? 'honk' : 'quack', e.x, e.y, 0.9);
    if (e.def.boss) this.engageBoss(e);
  }

  private updateEnemy(e: Enemy, dt: number) {
    const p = this.player, def = e.def;
    if (e.burnT > 0 || e.radT > 0) {
      const scale = def.boss ? BOSS_STATUS_MULT : 1;
      const burnDamage = Math.min(dt, e.burnT) * (e.burnHit?.effects?.burn?.dps ?? 0) * scale;
      const radDamage = Math.min(dt, e.radT) * (e.radHit?.effects?.rad?.dps ?? 0) * scale;
      e.hp -= burnDamage + radDamage;
      this.finishEnemyDamage(e, 0, 0, burnDamage >= radDamage ? e.burnHit : e.radHit);
      if (e.dead) return;
      e.burnT = Math.max(0, e.burnT - dt);
      e.radT = Math.max(0, e.radT - dt);
      if (e.burnT === 0) e.burnHit = undefined;
      if (e.radT === 0) e.radHit = undefined;
    }
    e.flash -= dt; e.atkCd -= dt; e.alertT -= dt; e.qT -= dt; e.hurtT -= dt;
    e.kick *= Math.exp(-dt * 16);
    const dx = p.x - e.x, dy = p.y - e.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const angTo = Math.atan2(dy, dx);
    const dv = this.dv;
    dv.x = 0; dv.y = 0;
    let faceA: number | null = null;
    e.stunT = Math.max(0, e.stunT - dt);
    if (e.stunT > 0) {
      // Flash bang: vision and weapon handling are suppressed, but physics still runs.
      e.canSee = false;
      e.visA *= 0.88;
      faceA = angTo + Math.sin(this.realT * 17 + e.id) * 0.9;
      if (e.state === 'engage') { e.state = 'hunt'; e.huntT = Math.max(e.huntT, 2.5); }
      if (e.special && e.special !== 'stun') { e.special = null; e.castSkill = null; }
    } else {
    // Egg-laying hen: lobs grenades on a timer whenever it can see the player.
    if (def.thrower) {
      e.nadeCd -= dt;
      if (e.nadeCd <= 0 && e.canSee && dist < 560 && !p.dead && this.mode !== 'demo') {
        e.nadeCd = 3.2 + Math.random() * 1.8;
        this.enemyThrowEgg(e, p.x, p.y);
      }
    }

    if (this.mode === 'demo') {
      e.vis = true;
      e.visA = 1;
      this.wander(e, dt, dv);
    } else {
      e.losT -= dt;
      if (e.losT <= 0) {
        e.losT = 0.09 + Math.random() * 0.07;
        e.los = dist < 1150 && !this.segmentInSmoke(e.x, e.y, p.x, p.y) && this.grid.los(e.x, e.y, p.x, p.y, F_SIGHT);
        e.vis = e.los && dist < 1100;
        let cs = e.los && !p.dead && dist < def.vision;
        if (cs && e.state === 'idle' && dist > 140 && Math.abs(angDiff(e.aim, angTo)) > 1.9) cs = false;
        e.canSee = cs;
      }
      e.visA += ((e.vis ? 1 : 0) - e.visA) * Math.min(1, dt * 10);
      if (p.dead && e.state !== 'idle') { e.state = 'idle'; e.homeX = e.x; e.homeY = e.y; }

      if (e.special) {
        this.updateSpecial(e, dt, dist, angTo);
        faceA = e.special === 'charge' || e.special === 'stun' ? null
          : e.special === 'chargeWind' && def.encounter ? Math.atan2(e.cdy, e.cdx) : angTo;
      } else {
        switch (e.state) {
          case 'idle':
            this.wander(e, dt, dv);
            if (e.canSee) this.alertEnemy(e);
            break;
          case 'react':
            faceA = angTo;
            e.reactT -= dt;
            if (e.reactT <= 0) { e.state = 'engage'; e.lostT = 0; }
            break;
          case 'search':
          case 'hunt':
            e.huntT -= dt;
            if (e.canSee) {
              if (e.state === 'search') { this.alertEnemy(e); e.reactT *= 0.6; }
              else { e.state = 'engage'; e.lostT = 0; e.alertT = 1; this.sfx.play('quack', e.x, e.y, 0.8); }
            } else if (e.huntT <= 0 || (e.def.boss && Math.hypot(e.x - e.homeX, e.y - e.homeY) > 650)) {
              e.state = 'idle';
              if (!e.def.boss) { e.homeX = e.x; e.homeY = e.y; }
              e.tx = e.homeX; e.ty = e.homeY; e.wanderT = 4;
            } else {
              this.flow(e, def.speed * (e.state === 'hunt' ? 0.95 : 0.75), dv);
            }
            break;
          case 'engage': {
            if (e.canSee) { e.lastX = p.x; e.lastY = p.y; e.lostT = 0; } else e.lostT += dt;
            if (e.lostT > 2.2) { e.state = 'hunt'; e.huntT = e.def.boss ? 5 : 10; e.qT = 1.5; break; }
            faceA = e.canSee ? angTo : Math.atan2(e.lastY - e.y, e.lastX - e.x);
            if (e.type === 'chicken') {
              if (e.canSee || dist < 70) { dv.x = (dx / dist) * def.speed; dv.y = (dy / dist) * def.speed; }
              else this.flow(e, def.speed, dv);
              if (dist < e.r + p.r + 7 && e.atkCd <= 0 && !p.dead) {
                this.damagePlayer(def.melee, e.x, e.y);
                e.atkCd = 0.7;
                e.kvx -= (dx / dist) * 160; e.kvy -= (dy / dist) * 160;
                this.sfx.play('peck', e.x, e.y);
              }
            } else {
              if (!e.canSee) this.flow(e, def.speed * 0.9, dv);
              else {
                e.strafeT -= dt;
                if (e.strafeT <= 0) { e.strafe = -e.strafe; e.strafeT = 0.7 + Math.random() * 1.1; }
                const nx = dx / dist, ny = dy / dist;
                let fx = 0, fy = 0;
                const pmax = e.weapon && e.weapon.pellets > 1 ? 200 : def.prefMax;
                const pmin = e.weapon && e.weapon.pellets > 1 ? 90 : def.prefMin;
                if (dist > pmax) { fx += nx; fy += ny; } else if (dist < pmin) { fx -= nx; fy -= ny; }
                fx += -ny * e.strafe * 0.8; fy += nx * e.strafe * 0.8;
                const l = Math.hypot(fx, fy) || 1;
                dv.x = (fx / l) * def.speed * 0.8; dv.y = (fy / l) * def.speed * 0.8;
              }
              this.enemyShoot(e, dt, dist, angTo);
              if (e.def.boss) this.prepareBossSkill(e, dt, dist, angTo);
            }
            break;
          }
        }
      }
    }
    }

    if (faceA !== null) e.aim = turnToward(e.aim, faceA, dt * (e.state === 'engage' ? 6.5 : 5));
    else if (Math.abs(dv.x) + Math.abs(dv.y) > 5 && e.special !== 'charge') e.aim = turnToward(e.aim, Math.atan2(dv.y, dv.x), dt * 6);

    if (e.special === 'charge') {
      e.vx = e.cdx * 640; e.vy = e.cdy * 640;
    } else {
      const k = Math.min(1, dt * 8);
      e.vx += (dv.x - e.vx) * k; e.vy += (dv.y - e.vy) * k;
    }
    if (e.chillT > 0) {
      e.chillT -= dt;
      const slow = 0.42;
      e.vx *= slow; e.vy *= slow;
    }
    // MG suppression: lighter than a chill but refreshes on every hit.
    if (e.suppressT > 0) {
      e.suppressT -= dt;
      e.vx *= 0.72; e.vy *= 0.72;
    }
    e.x += (e.vx + e.kvx) * dt;
    e.y += (e.vy + e.kvy) * dt;
    e.kvx *= Math.exp(-dt * 9); e.kvy *= Math.exp(-dt * 9);
    const col = this.grid.resolve(e, e.r, F_MOVE);
    this.resolveIcewalls(e, e.r);
    e.x = clamp(e.x, e.r, this.map.w - e.r); e.y = clamp(e.y, e.r, this.map.h - e.r);
    if (col && e.special === 'charge') {
      e.special = 'stun'; e.specialT = 1.5; e.castSkill = null; e.castCount++; e.chargeCd = e.def.encounter?.phases[e.skillPhase].cooldown ?? 9;
      this.addTrauma(Math.max(0, 0.6 - dist / 1500));
      this.sfx.play('stun', e.x, e.y);
      this.puff(e.x + e.cdx * 20, e.y + e.cdy * 20, 3, 'rgba(116,99,75,0.42)', 5, 54, .18);
      this.text(e.x, e.y - 40, '晕眩!', '#ffd23f', 18, true);
    }
    e.walk += Math.hypot(e.vx, e.vy) * dt * 0.06;
  }

  private prepareBossSkill(e: Enemy, dt: number, dist: number, angTo: number) {
    e.honkCd -= dt;
    e.chargeCd -= dt;
    if (this.mapId === 'outpost' && e.type === 'ironGuard' && e.canSee && dist < 720) {
      this.armorSupportCd -= dt;
      if (this.armorSupportCd <= 0) {
        this.callOutpostArmor(e);
        this.armorSupportCd = e.phase ? 11 : 16;
      }
    }
    if (!e.canSee || e.special) return;
    const profile = e.def.encounter;
    const phase = profile?.phases[e.phase];
    const cycle = profile?.phaseCycles?.[e.phase] ?? profile?.skillCycle, next = cycle?.[e.castCount % cycle.length] ?? profile?.skill ?? 'slam';
    // Too close to charge? Substitute a stagger slam so a skill-cycling boss never stalls.
    const skill = next === 'charge' && e.chargeCd <= 0 && dist <= 140 ? 'slam' : next;
    e.castSkill = skill;
    if (skill === 'summon') {
      // Summoning needs no line of sight — the brood calls from its nest.
      if (e.honkCd <= 0) {
        e.special = 'summonWind';
        e.specialT = phase?.windup ?? 0.9;
      } else return;
    } else if (AIRBASE_SKILLS.has(skill)) {
      // Airbase signature skills: long reach, telegraph then resolve via bossNew().
      if (e.honkCd <= 0 && dist < 900) this.bossPrep(e, skill, phase);
      else { e.castSkill = null; return; }
    } else if (skill !== 'charge' && e.honkCd <= 0 && dist < (phase?.range ?? 290)) {
      e.special = 'honkWind';
      e.specialT = phase?.windup ?? 0.6;
    } else if (skill === 'charge' && e.chargeCd <= 0 && dist > 140 && dist < (phase?.range ?? 560)) {
      e.special = 'chargeWind';
      e.specialT = phase?.windup ?? 0.75;
      e.cdx = Math.cos(angTo);
      e.cdy = Math.sin(angTo);
    } else { e.castSkill = null; return; }
    e.skillPhase = e.phase;
  }

  private callOutpostArmor(e: Enemy) {
    const existing = this.vehicles.filter(v => v.hostile && v.hp > 0).length;
    let count = Math.min(e.phase ? 2 : 1, 3 - existing);
    const a = Math.atan2(e.y - this.player.y, e.x - this.player.x);
    for (const radius of [270, 350, 450]) {
      for (const offset of [0, -.65, .65, -1.3, 1.3, -2, 2, Math.PI]) {
        if (count <= 0) return;
        const x = e.x + Math.cos(a + offset) * radius, y = e.y + Math.sin(a + offset) * radius;
        if (Math.hypot(x - this.player.x, y - this.player.y) < 220 || !this.vehicleSpace(x, y, VEHICLES.tank.radius + 12, null, F_MOVE)
          || this.enemies.some(unit => !unit.dead && Math.hypot(x - unit.x, y - unit.y) < VEHICLES.tank.radius + unit.r)) continue;
        this.spawnVehicle({ kind: 'tank', x, y, heading: Math.atan2(this.player.y - y, this.player.x - x), hostile: true }, 155);
        count--;
        this.puff(x, y, 12, '#bfcacc', 12, 95, .7);
        this.text(x, y - 56, '敌方坦克增援', '#ff8a5c', 19, true);
        this.sfx.play('alarm', x, y);
      }
    }
  }

  private bossPrep(e: Enemy, skill: BossSkillKind, phase?: { windup: number; cooldown: number; damage: number; range: number }) {
    const p = this.player;
    const profile = e.def.encounter;
    e.special = 'newWind';
    e.specialT = phase?.windup ?? 1;
    e.lines = [];
    e.marks = [];
    e.scanA = 0;
    e.scanR = phase?.range ?? 900;
    const toward = Math.atan2(p.y - e.y, p.x - e.x);
    if (skill === 'slagRain') {
      // H1 熔渣雨：三条平行航线横扫玩家所在区域。
      for (let k = -1; k <= 1; k++) {
        const ox = Math.cos(toward + Math.PI / 2) * k * 120, oy = Math.sin(toward + Math.PI / 2) * k * 120;
        e.lines.push({ x0: p.x + ox - Math.cos(toward) * 650, y0: p.y + oy - Math.sin(toward) * 650,
          x1: p.x + ox + Math.cos(toward) * 650, y1: p.y + oy + Math.sin(toward) * 650, w: 60 });
      }
    } else if (skill === 'sporeSplit') {
      // H1 孢子囊分裂：三团孢子囊从鸭后身边扇形分飞，中间一条正对玩家。
      for (const off of [-.45, 0, .45]) {
        e.lines.push({ x0: e.x, y0: e.y, x1: e.x + Math.cos(toward + off) * 1300, y1: e.y + Math.sin(toward + off) * 1300, w: 60 });
      }
    } else if (skill === 'gunRun') {
      // H1 扫射突击：两条交叉扫射线罩住玩家，落下后立刻接一次冲锋。
      for (const off of [-.6, .6]) {
        const a = toward + off;
        e.lines.push({ x0: p.x - Math.cos(a) * 650, y0: p.y - Math.sin(a) * 650, x1: p.x + Math.cos(a) * 650, y1: p.y + Math.sin(a) * 650, w: 70 });
      }
    } else if (skill === 'iceBox') {
      // H1 冰墙围合：在玩家左右和身后立起三面冰墙，只留朝向 BOSS 的一面缺口。
      const s = e.phase ? 170 : 150, ux = Math.cos(toward), uy = Math.sin(toward), vx = -uy, vy = ux;
      const side = (cx: number, cy: number, dx: number, dy: number) => e.lines.push({ x0: cx - dx * s, y0: cy - dy * s, x1: cx + dx * s, y1: cy + dy * s, w: 30 });
      side(p.x + vx * s, p.y + vy * s, ux, uy);
      side(p.x - vx * s, p.y - vy * s, ux, uy);
      side(p.x + ux * s, p.y + uy * s, vx, vy);
    } else if (skill === 'anchorRing') {
      // H1 锚雷环阵：一圈锚雷把玩家围在中间（二阶段 10 颗）。
      const n = e.phase ? 10 : 8, rr = e.phase ? 175 : 150;
      for (let k = 0; k < n; k++) e.marks.push({ x: p.x + Math.cos(k * TAU / n) * rr, y: p.y + Math.sin(k * TAU / n) * rr, mine: true });
    } else if (skill === 'strafe' || skill === 'napalm') {
      const lineCount = skill === 'strafe' && e.phase ? 2 : 1;
      const length = 1300;
      for (let k = 0; k < lineCount; k++) {
        const a = Math.atan2(p.y - e.y, p.x - e.x) + (k ? Math.PI / 2 : 0) + (Math.random() - 0.5) * 0.3;
        e.lines.push({
          x0: p.x - Math.cos(a) * length / 2, y0: p.y - Math.sin(a) * length / 2,
          x1: p.x + Math.cos(a) * length / 2, y1: p.y + Math.sin(a) * length / 2,
          w: skill === 'strafe' ? 70 : 60,
        });
      }
    } else if (skill === 'scan') {
      e.scanA = Math.atan2(p.y - e.y, p.x - e.x) - 1.2;
    } else if (skill === 'icewall') {
      const a = Math.atan2(p.y - e.y, p.x - e.x) + Math.PI / 2;
      const cx = (e.x + p.x) / 2, cy = (e.y + p.y) / 2;
      const length = e.phase ? 420 : 300;
      e.lines.push({
        x0: cx - Math.cos(a) * length / 2, y0: cy - Math.sin(a) * length / 2,
        x1: cx + Math.cos(a) * length / 2, y1: cy + Math.sin(a) * length / 2,
        w: 30,
      });
    } else if (skill === 'mines') {
      for (let k = 0; k < (e.phase ? 7 : 5); k++) {
        const a = Math.random() * TAU, d = 60 + Math.random() * 260;
        e.marks.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, mine: true });
      }
    }
    const label = profile?.skillLabels?.[skill];
    if (label) this.text(e.x, e.y - 54, label, profile?.ringColor ?? '#ffb37a', 22, true);
    this.sfx.play('alarm', e.x, e.y, 0.6);
  }

  /** Resolve an airbase boss's staged telegraph into its actual effect. */
  private bossNew(e: Enemy, skill: BossSkillKind, phase?: { windup: number; cooldown: number; damage: number; range: number }) {
    const p = this.player;
    const dmg = phase?.damage ?? 20;
    const label = e.def.encounter?.skillLabels?.[skill];
    const base = SKILL_BASE[skill] ?? skill;
    switch (base) {
      case 'strafe':
      case 'napalm': {
        for (const line of e.lines) {
          const v = this.spawnVehicle({ kind: 'fighter', x: line.x0, y: line.y0,
            heading: Math.atan2(line.y1 - line.y0, line.x1 - line.x0), hostile: true });
          v.altitude = 112;
          v.flying = true;
          v.throttle = 1;
          v.airstrike = { endX: line.x1, endY: line.y1, skill: base, damage: dmg * .85, duration: e.phase ? 7 : 5 };
        }
        this.sfx.play(base === 'strafe' ? 'lmg' : 'throw', e.x, e.y, 1.2);
        this.text(e.x, e.y - 56, label ? `${label}！` : base === 'strafe' ? '僚机扫射！' : '僚机投弹！', '#ffb03a', 22, true);
        break;
      }
      case 'scan': {
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        if (d < (phase?.range ?? 900) && this.grid.los(e.x, e.y, p.x, p.y, F_SIGHT) && !p.dead) {
          this.text(p.x, p.y - 40, '被雷达锁定！', '#4ad1ff', 20, true);
          for (let k = 0; k < (e.phase ? 3 : 2); k++) {
            const sp = 1600;
            const shootA = a + (k - 0.5) * 0.03;
            this.bullets.push({
              x: e.x, y: e.y, ox: e.x, oy: e.y,
              vx: Math.cos(shootA) * sp, vy: Math.sin(shootA) * sp,
              dmg: dmg * 1.3, life: 1100 / sp, from: 1, pierce: 0, src: e, w: 3.4, shape: 'needle', crit: false, chill: true,
            });
          }
          this.sfx.play('sniper', e.x, e.y, 1);
        } else this.text(e.x, e.y - 56, '失去目标', '#9cc8ff', 16);
        break;
      }
      case 'icewall': {
        let built = 0;
        for (const line of e.lines) {
          const steps = Math.ceil(Math.hypot(line.x1 - line.x0, line.y1 - line.y0) / 34);
          for (let k = 0; k <= steps; k++) {
            const t = k / steps;
            const x = line.x0 + (line.x1 - line.x0) * t;
            const y = line.y0 + (line.y1 - line.y0) * t;
            if (Math.hypot(x - p.x, y - p.y) < 30) continue;
            this.icewalls.push({
              id: 600000 + built++, t: 1, x, y, w: 0, h: 0, r: 16,
              f: F_MOVE | F_BULLET | F_SIGHT, kind: 'icewall', v: 0, stamp: 0, dead: false,
              hp: 60, life: e.phase ? 10 : 8,
            });
          }
        }
        this.sfx.play('shield', e.x, e.y, 1);
        this.text(e.x, e.y - 56, '冰墙封锁！', '#9fe6ff', 20, true);
        break;
      }
      case 'mines': {
        for (const mark of e.marks) {
          if (!mark.mine) continue;
          this.mines.push({ x: mark.x, y: mark.y, t: 0, arm: 0.8, r: 70, label });
        }
        this.text(e.x, e.y - 56, label ? `${label}！` : '冰霜地雷！', '#9fe6ff', 20, true);
        break;
      }
      default:
        break;
    }
    e.lines = [];
    e.marks = [];
  }

  private updateSpecial(e: Enemy, dt: number, dist: number, angTo: number) {
    const p = this.player;
    const phase = e.def.encounter?.phases[e.skillPhase];
    e.specialT -= dt;
    switch (e.special) {
      case 'honkWind':
        if (e.specialT <= 0) {
          this.honk(e, dist);
          // H1 三段震地：同一次施放内连续落地三次，每段之间 0.45 秒前摇。
          if (e.castSkill === 'quake' && (e.echo ?? 0) < QUAKE_STEPS.length - 1) { e.echo = (e.echo ?? 0) + 1; e.specialT = .45; break; }
          e.echo = 0; e.special = null; e.castSkill = null; e.castCount++; e.honkCd = phase?.cooldown ?? (7 + Math.random() * 3);
        }
        break;
      case 'summonWind':
        if (e.specialT <= 0) {
          this.summonMinions(e, e.skillPhase);
          e.special = null; e.castSkill = null; e.castCount++;
          e.honkCd = phase?.cooldown ?? 9;
        }
        break;
      case 'chargeWind':
        if (!phase) { e.cdx = Math.cos(angTo); e.cdy = Math.sin(angTo); }
        if (e.specialT <= 0) { e.special = 'charge'; e.specialT = phase ? phase.range / 640 : 0.6; this.sfx.play('honk', e.x, e.y, 0.7); }
        break;
      case 'charge': {
        const hitPlayer = dist < e.r + p.r + 6 && !p.dead;
        if (hitPlayer) {
          this.damagePlayer(phase?.damage ?? 30, e.x, e.y);
          if (p.rollT <= 0) {
            p.kvx += e.cdx * 750; p.kvy += e.cdy * 750;
            this.addTrauma(0.5);
          }
        }
        if (hitPlayer || e.specialT <= 0) {
          e.special = null; e.castSkill = null; e.castCount++;
          e.chargeCd = phase?.cooldown ?? 9;
        }
        break;
      }
      case 'stun':
        if (Math.random() < 0.15) {
          const q = this.P(P_STAR, e.x + rand(-14, 14), e.y - 30, rand(-30, 30), -30, 0.6, 3.5, '#ffd23f');
          if (q) q.vr = 6;
        }
        if (e.specialT <= 0) e.special = null;
        break;
      case 'newWind':
        if (e.specialT > 0) break;
        if (e.castSkill) {
          this.bossNew(e, e.castSkill, e.def.encounter?.phases[e.skillPhase]);
        }
        if (e.castSkill === 'gunRun' && !p.dead) {
          // H1 扫射突击：扫射落下后不进冷却，直接接一次冲锋（冲锋伤害仍取阶段 damage）。
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          e.special = 'chargeWind'; e.specialT = .45; e.cdx = Math.cos(a); e.cdy = Math.sin(a); e.castSkill = 'charge';
          e.honkCd = e.def.encounter?.phases[e.skillPhase].cooldown ?? 8; // 冲锋结束时才 castCount++，整招只占招式表一格
          break;
        }
        e.special = null; e.castSkill = null; e.castCount++;
        e.honkCd = e.def.encounter?.phases[e.skillPhase].cooldown ?? 8;
        break;
      default:
        e.special = null;
    }
  }

  private honk(e: Enemy, dist: number) {
    const p = this.player;
    const enc = e.def.encounter;
    const cast = this.bossSkill(e), skill = SKILL_BASE[cast] ?? cast;
    const phase = enc?.phases[e.skillPhase];
    const range = (phase?.range ?? 290) * (cast === 'quake' ? QUAKE_STEPS[e.echo ?? 0] ?? 1 : 1);
    if (e.type === 'frostMarshal' || e.type === 'duckKing') {
      const frost = e.type === 'frostMarshal';
      this.bossBursts.push({ kind: frost ? 'frost' : 'coins', x: e.x, y: e.y, range, age: 0, duration: frost ? 1.05 : 1.26 });
    }
    this.sfx.play('honk', e.x, e.y, 1.3);
    // Each boss reads differently: pulse = chill/heat ring, slam = ground shockwave.
    const tint = enc?.ringColor ?? (skill === 'pulse' ? 'rgba(208,103,47,0.68)' : 'rgba(166,131,73,0.60)');
    const ring = this.P(P_RING, e.x, e.y, 0, 0, .52, 20, tint);
    if (ring) ring.grow = range * 2;
    if (skill === 'slam') {
      this.text(e.x, e.y - 46, enc?.hitText ?? '震地践踏！', '#ffe9a8', 26, true);
      this.addTrauma(Math.max(0, 0.7 - dist / 1500));
      if (dist < range && !p.dead && p.rollT <= 0) {
        const nx = (p.x - e.x) / (dist || 1), ny = (p.y - e.y) / (dist || 1);
        this.damagePlayer(phase?.damage ?? 18, e.x, e.y);
        p.kvx += nx * 760; p.kvy += ny * 760; // heavy knockback, goes through cover
      }
      // Rally: wake nearby allies — a distinct crowd-control boss.
      const wake = e.skillPhase === 1 ? 12 : 8;
      for (const o of this.enemies) {
        if (o !== e && o.state === 'idle' && Math.hypot(o.x - e.x, o.y - e.y) < 950) {
          o.state = 'hunt'; o.huntT = wake; o.qT = 1.4;
        }
      }
      this.msg(`⚠ ${e.def.name}震地！附近鸭匪被唤醒`, '#ffd98a');
      return;
    }
    // pulse (hot foundry / freezing marshal) — needs line of sight, straight damage, strong knockback
    this.text(e.x, e.y - 46, enc?.hitText ?? '炉心热浪！', enc?.ringColor ?? '#ff8a1e', 26, true);
    this.addTrauma(Math.max(0, 0.65 - dist / 1400));
    if (dist < range && this.grid.los(e.x, e.y, p.x, p.y, F_SIGHT)) {
      this.damagePlayer(phase?.damage ?? 24, e.x, e.y);
      if (e.type === 'frostMarshal' && !p.dead && p.rollT <= 0) {
        p.chillT = Math.max(p.chillT, e.skillPhase === 1 ? 2.4 : 1.8);
        this.text(p.x, p.y - 34, '寒潮减速！', '#9fe6ff', 18, true);
      }
      if (p.rollT <= 0 && !p.dead) {
        p.kvx += (p.x - e.x) / dist * 680;
        p.kvy += (p.y - e.y) / dist * 680;
      }
    }
  }

  /** Hatch a fresh wave around a summoner boss. Capped to keep the fight readable. */
  private summonMinions(e: Enemy, phase: 0 | 1) {
    const cfg = e.def.encounter?.summon;
    if (!cfg) return;
    const count = cfg.counts[phase];
    if (this.enemies.length > 26) {
      this.msg('鸭后的巢穴已挤满杂兵', '#b4ff8c');
      return;
    }
    this.text(e.x, e.y - 52, cfg.types.length ? '孵巢增援！' : '召集护卫！', '#b4ff8c', 24, true);
    this.sfx.play('alarm');
    for (let i = 0; i < count && this.enemies.length < 34; i++) {
      const type = cfg.types[i % cfg.types.length];
      const a = Math.random() * TAU;
      const d = 95 + Math.random() * 150;
      const minion = this.spawnEnemy(type, e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, 'hunt');
      minion.huntT = 22;
      minion.alertT = 1;
      minion.lastX = this.player.x;
      minion.lastY = this.player.y;
      const puff = this.P(P_SMOKE, minion.x, minion.y, 0, 0, 0.4, 10, '#d7f5b4');
      if (puff) puff.grow = 46;
    }
    this.msg(`⚠ ${e.def.name}召来 ${count} 名增援`, '#ffd98a');
  }

  private enemyShoot(e: Enemy, dt: number, dist: number, angTo: number) {
    const w = e.weapon;
    if (!w) return;
    const p = this.player;
    e.cd -= dt;
    if (e.reloadT > 0) {
      e.reloadT -= dt;
      if (e.reloadT <= 0) e.ammo = w.mag;
      return;
    }
    if (!e.canSee || p.dead || dist > w.range * 0.9 + 60) return;
    if (Math.abs(angDiff(e.aim, angTo)) > 0.35) return;
    if (e.burst <= 0) {
      e.burstPause -= dt;
      if (e.burstPause <= 0) e.burst = w.pellets > 1 ? 1 : randInt(e.def.burst[0], e.def.burst[1]);
      return;
    }
    if (e.cd > 0) return;
    e.cd = 1 / (w.rate * (e.type === 'goose' ? 0.7 : 0.5));
    e.ammo--;
    e.burst--;
    if (e.burst <= 0) e.burstPause = (w.pellets > 1 ? 0.9 : 0.5) + Math.random() * 0.6;
    if (e.ammo <= 0) { e.reloadT = w.reload * 1.4; e.burst = 0; }
    const ca = Math.cos(e.aim), sa = Math.sin(e.aim);
    const F = e.r * 0.6 + w.len + 4, S = e.r * 0.3 + 2.5;
    const mx = e.x + ca * F - sa * S, my = e.y + sa * F + ca * S;
    if (this.grid.raycast(e.x, e.y, mx, my, F_BULLET, this.hit)) return;
    const acc = e.def.accuracy * (Math.hypot(p.vx, p.vy) > 100 ? 1.25 : 1);
    const sp = e.def.bulletSpeed * (w.id === 'sniper' ? 1.6 : 1);
    const shape = weaponProjectile(w.id);
    for (let i = 0; i < w.pellets; i++) {
      const a = e.aim + gauss() * acc + (w.pellets > 1 ? (Math.random() - 0.5) * w.spread * 2 : 0);
      this.bullets.push({ x: mx, y: my, ox: mx, oy: my, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: w.dmg * e.def.dmgMul * (e.radT > 0 ? RAD_SHOT_MULT : 1),
        life: (w.range * 0.95) / sp, from: 1, pierce: 0, src: e, w: w.pellets > 1 ? 1.7 : 2.4, shape, crit: false, chill: e.type === 'frostMarshal' });
    }
    e.kick = w.kick * 0.8;
    if (e.visA > 0.05 || dist < 900) {
      this.lights.push({ x: mx, y: my, r: 70, color: '#ff9a5a', life: 0.06, max: 0.06 });
      const m = this.P(P_MUZZLE, mx, my, 0, 0, 0.05, 8 + w.kick, '#ffb38a');
      if (m) m.rot = e.aim;
    }
    this.sfx.play('eshot', e.x, e.y, w.pellets > 1 ? 1.2 : 0.9);
  }

  // ---------------------------------------------------------------- projectiles
  private hitVehicle(b: Bullet, dx: number, dy: number, z0: number, before: number) {
    let hit: Vehicle | undefined;
    for (const v of this.vehicles) {
      if (v.hp <= 0 || v === b.vehicle || (b.from === 1 && v !== this.activeVehicle) || b.dmg <= 0) continue;
      const t = segCircle(b.x, b.y, dx, dy, v.x, v.y, VEHICLES[v.kind].radius * .88);
      if (t < 0 || t >= before) continue;
      const z = z0 + ((b.z ?? z0) - z0) * t;
      if (Math.abs(z - (v.altitude + 20)) > 37) continue;
      hit = v;
      before = t;
    }
    if (!hit) return false;
    const x = b.x + dx * before, y = b.y + dy * before;
    const flash = this.P(P_SPARK, x, y, 0, 0, .18, 11, '#ffbc76');
    if (flash) flash.z = b.z ?? 18;
    const z = z0 + ((b.z ?? z0) - z0) * before;
    const damage = b.dmg * (1 + (b.antiArmor ?? 0) * .5);
    if (b.crit && !this.vehicleLocked(hit)) this.criticalImpact(x, y, Math.atan2(b.vy, b.vx));
    this.damageVehicle(hit, damage, b.from === 0, x, y, z);
    if (b.from === 0 && this.mapId === 'vehicleRange') this.rangeHits++;
    if (b.explosive) this.booms.push({ x, y, t: .02, r: b.blastR ?? 112, dmg: b.blastDmg ?? 92, hostile: b.from === 1, bullet: b.from === 0 ? b : undefined });
    return true;
  }

  private updateBullets(dt: number) {
    const p = this.player;
    const bs = this.bullets;
    for (let i = bs.length - 1; i >= 0; i--) {
      const b = bs[i];
      if (b.from === 0 && this.input.touchMode) this.bulletMagnetism(b);
      const dx = b.vx * dt, dy = b.vy * dt;
      if (b.z !== undefined && (b.vz || b.antiAir)) {
        const startZ = b.z;
        const endZ = Math.max(10, startZ + (b.vz ?? 0) * dt);
        b.z = endZ;
        if (b.antiAir || endZ > 36) {
          const drone = b.antiAir && b.from === 0 ? this.rangeDrones.find(target => {
            if (target.reset > 0) return false;
            const t = segCircle(b.x, b.y, dx, dy, target.x, target.y, 28);
            return t >= 0 && Math.abs(startZ + (endZ - startZ) * t - target.altitude) < 34;
          }) : undefined;
          if (drone) {
            drone.reset = 2.2;
            this.rangeHits++;
            const flash = this.P(P_SPARK, drone.x, drone.y, 0, 0, .48, 22, '#ffb554');
            if (flash) flash.z = drone.altitude;
            this.sfx.play('explosion', drone.x, drone.y);
          }
          const hitVehicle = !drone && this.hitVehicle(b, dx, dy, startZ, 2);
          b.life -= dt;
          b.x += dx;
          b.y += dy;
          if (drone || hitVehicle || b.life <= 0) { bs[i] = bs[bs.length - 1]; bs.pop(); }
          continue;
        }
      }
      let tW = 2, ws: Solid | null = null, wnx = 0, wny = 0;
      if (this.grid.raycast(b.x, b.y, b.x + dx, b.y + dy, F_BULLET, this.hit)) { tW = this.hit.t; ws = this.hit.s; wnx = this.hit.nx; wny = this.hit.ny; }
      // Ice walls sit outside the static grid; check them as circles.
      let iceW: Icewall | null = null;
      const iceOut: { w: Icewall; t: number } = { w: null as unknown as Icewall, t: 0 };
      if (this.raycastIcewalls(b.x, b.y, b.x + dx, b.y + dy, iceOut) && iceOut.t < tW) { tW = iceOut.t; iceW = iceOut.w; wnx = 0; wny = 0; }
      let tE = 2;
      let te: Enemy | null = null;
      let hp = false;
      if (b.from === 0) {
        for (const e of this.enemies) {
          if (e.dead || b.hitIds?.includes(e.id)) continue;
          const t = segCircle(b.x, b.y, dx, dy, e.x, e.y, e.r + 2);
          if (t >= 0 && t < tE) { tE = t; te = e; }
        }
      } else if (!p.dead && !this.activeVehicle && b.dmg > 0) {
        const t = segCircle(b.x, b.y, dx, dy, p.x, p.y, p.r + 1);
        if (t >= 0) { tE = t; hp = true; }
      }
      if (this.vehicles.length && this.hitVehicle(b, dx, dy, b.z ?? 17, Math.min(tW, tE))) {
        bs[i] = bs[bs.length - 1]; bs.pop();
        continue;
      }
      if ((te || hp) && tE < tW) {
        const hx = b.x + dx * tE, hy = b.y + dy * tE;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const nx = b.vx / sp, ny = b.vy / sp;
        if (te) {
          // Shotgun passive: full damage at point-blank, falloff past mid range.
          let hitDmg = b.dmg;
          if (b.shotgun) {
            const travel = Math.hypot(hx - b.ox, hy - b.oy);
            if (travel <= SHOTGUN_CLOSE_RANGE) hitDmg *= SHOTGUN_CLOSE_BONUS * (b.closeDamage ?? 1);
            else if (travel >= SHOTGUN_FAR_RANGE) hitDmg *= SHOTGUN_FAR_FALLOFF;
          }
          this.damageEnemy(te, hitDmg, nx, ny, b.crit, hx, hy, false, b.antiArmor ?? 0, 'weapon', b);
          this.stats.hits++;
          // MG passive: suppression slows the target for a short window.
          if (b.suppress && !te.dead) {
            if (te.suppressT <= 0) this.text(hx, hy - 24, '压制!', '#ffd166', 12);
            te.suppressT = Math.max(te.suppressT, b.combo === 'hold' ? 1.2 : 0.8);
          }
          if (b.chill) {
            te.chillT = 2.4;
            this.text(hx, hy - 22, '冰缓!', '#9fe6ff', 13);
            for (let q = 0; q < 6; q++) {
              const pa = Math.random() * TAU, ps = rand(30, 120);
              const pt = this.P(P_SPARK, hx, hy, Math.cos(pa) * ps, Math.sin(pa) * ps, rand(0.3, 0.6), rand(1.5, 3), '#8fdcff');
              if (pt) pt.drag = 3;
            }
          }
          if (b.explosive) {
            // Rockets detonate where they land — damage falls off with distance.
            this.booms.push({ x: hx, y: hy, t: 0.02, r: b.blastR ?? 165, dmg: b.blastDmg ?? 115, bullet: b });
            bs[i] = bs[bs.length - 1]; bs.pop();
            continue;
          }
          if (b.pierce > 0) {
            b.pierce--;
            (b.hitIds ??= []).push(te.id);
            b.x = hx + nx * 2; b.y = hy + ny * 2;
            b.dmg *= 0.75;
            continue;
          }
        } else {
          if (p.rollT > 0) {
            this.damagePlayer(b.dmg, b.x, b.y);
            b.x += dx; b.y += dy; b.life -= dt;
            if (b.life <= 0) { bs[i] = bs[bs.length - 1]; bs.pop(); }
            continue;
          }
          this.damagePlayer(b.dmg, b.src ? b.src.x : b.x - nx * 100, b.src ? b.src.y : b.y - ny * 100);
          if (b.explosive) this.booms.push({ x: hx, y: hy, t: .02, r: b.blastR ?? 75, dmg: b.blastDmg ?? 8, hostile: true });
          if (b.chill && !p.dead) {
            p.chillT = Math.max(p.chillT, 1.5);
            this.text(p.x, p.y - 32, '冰弹减速！', '#9fe6ff', 16, true);
          }
        }
        bs[i] = bs[bs.length - 1]; bs.pop();
        continue;
      }
      if (ws || iceW) {
        const hx = b.x + dx * tW, hy = b.y + dy * tW;
        if (iceW) {
          // Small blue chips show the impact without a bright lingering line.
          iceW.hp -= b.dmg;
          if (iceW.hp <= 0) iceW.dead = true;
          for (let q = 0; q < 3; q++) {
            const pa = Math.random() * TAU, ps = rand(25, 65);
            const pt = this.P(P_DEBRIS, hx, hy, Math.cos(pa) * ps, Math.sin(pa) * ps, rand(.09,.17), rand(1.2,2.4), '#5395ac');
            if (pt) { pt.z = 8; pt.vz = 25; pt.drag = 6; }
          }
          bs[i] = bs[bs.length - 1]; bs.pop();
          continue;
        }
        if (!ws) continue;
        this.impact(hx, hy, wnx, wny, ws);
        if (ws.kind === 'range_target' && b.from === 0 && !b.explosive) this.rangeHits++;
        if (b.explosive) {
          this.booms.push({ x: hx, y: hy, t: 0.02, r: b.blastR ?? 165, dmg: b.blastDmg ?? 115, hostile: b.from === 1, bullet: b.from === 0 ? b : undefined });
          if (ws.kind === 'barrel' && !ws.dead) { ws.dead = true; this.booms.push({ x: ws.x, y: ws.y, t: 0.1, r: 150, dmg: 130, playerCredit: b.from === 0 }); }
          bs[i] = bs[bs.length - 1]; bs.pop();
          continue;
        }
        if (ws.kind === 'barrel' && !ws.dead) {
          ws.hp -= b.dmg;
          if (ws.hp <= 0) { ws.dead = true; this.booms.push({ x: ws.x, y: ws.y, t: 0.03, r: 150, dmg: 130, playerCredit: b.from === 0 }); }
        }
        bs[i] = bs[bs.length - 1]; bs.pop();
        continue;
      }
      b.x += dx; b.y += dy;
      b.life -= dt;
      if (b.life <= 0) {
        if (b.explosive) this.booms.push({ x: b.x, y: b.y, t: 0.02, r: b.blastR ?? 165, dmg: b.blastDmg ?? 115, hostile: b.from === 1, bullet: b.from === 0 ? b : undefined });
        bs[i] = bs[bs.length - 1]; bs.pop();
      }
    }
  }

  private updateGrenades(dt: number) {
    const gs = this.grenades;
    for (let i = gs.length - 1; i >= 0; i--) {
      const g = gs[i];
      g.fuse -= dt;
      g.spin += dt * 12;
      g.vz -= 900 * dt;
      g.z += g.vz * dt;
      if (g.z <= 0) {
        g.z = 0;
        if (g.vz < -80) { g.vz = -g.vz * 0.35; g.vx *= 0.7; g.vy *= 0.7; this.sfx.play('bounce', g.x, g.y); }
        else g.vz = 0;
      }
      if (g.z === 0) { const f = Math.exp(-dt * 4); g.vx *= f; g.vy *= f; }
      const nx = g.x + g.vx * dt, ny = g.y + g.vy * dt;
      if (this.grid.raycast(g.x, g.y, nx, ny, F_BULLET, this.hit)) {
        const h = this.hit;
        g.x += g.vx * dt * h.t * 0.8; g.y += g.vy * dt * h.t * 0.8;
        const dot = g.vx * h.nx + g.vy * h.ny;
        g.vx = (g.vx - 2 * dot * h.nx) * 0.5; g.vy = (g.vy - 2 * dot * h.ny) * 0.5;
        this.sfx.play('bounce', g.x, g.y);
      } else { g.x = nx; g.y = ny; }
      if (g.fuse <= 0) { this.resolveThrowable(g); gs.splice(i, 1); }
    }
  }

  private segmentInSmoke(x1: number, y1: number, x2: number, y2: number) {
    const dx = x2 - x1, dy = y2 - y1;
    for (const s of this.smokes) {
      if (s.t < 0.25) continue;
      if (segCircle(x1, y1, dx, dy, s.x, s.y, s.r * 0.85) >= 0) return true;
    }
    return false;
  }

  private resolveThrowable(g: Grenade) {
    const def = THROWABLES[g.kind];
    if (g.egg) { this.explode(g.x, g.y, 118, 60, true); return; }
    switch (g.kind) {
      case 'grenade':
        this.explode(g.x, g.y, def.radius, def.damage, false, true, g);
        break;
      case 'smoke': {
        this.smokes.push({ x: g.x, y: g.y, r: def.radius, t: 0, dur: 9, pulse: Math.random() * 6 });
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * TAU, d = Math.random() * def.radius * 0.6;
          const q = this.P(P_SMOKE, g.x + Math.cos(a) * d, g.y + Math.sin(a) * d, rand(-25, 25), rand(-25, 25), rand(0.6, 1.6), rand(18, 34), 'rgba(188,199,204,0.36)');
          if (q) q.grow = 42;
        }
        this.text(g.x, g.y - 34, '烟雾展开！', def.color, 18, true);
        this.sfx.play('throw', g.x, g.y, 0.6);
        break;
      }
      case 'flash': {
        let hits = 0;
        for (const e of this.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - g.x, e.y - g.y);
          if (d > def.radius + e.r || !this.grid.los(g.x, g.y, e.x, e.y, F_SIGHT)) continue;
          e.stunT = 2.6;
          hits++;
          this.text(e.x, e.y - 40, '目眩!', '#fff3b0', 18, true);
          for (let i = 0; i < 8; i++) {
            const q = this.P(P_STAR, e.x + rand(-12, 12), e.y - 26 + rand(-8, 8), rand(-40, 40), rand(-70, -20), rand(0.5, 1), 3 + Math.random() * 2, '#fff6b0');
            if (q) q.vr = 5;
          }
        }
        this.lights.push({ x: g.x, y: g.y, r: def.radius * 2.4, color: '#fffbe0', life: 0.35, max: 0.35 });
        this.msg(hits ? `闪光命中 ${hits} 个目标，目眩 2.6 秒` : '闪光弹未命中目标', def.color);
        this.sfx.play('explosion', g.x, g.y, 0.45);
        break;
      }
      case 'fire': {
        this.fires.push({ x: g.x, y: g.y, r: def.radius, t: 0, dur: 6, tick: 0, throwable: g });
        this.msg('燃烧区域形成，靠近会被灼烧', def.color);
        this.sfx.play('explosion', g.x, g.y, 0.35);
        break;
      }
    }
  }

  private updateSmokes(dt: number) {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.t += dt; s.pulse += dt;
      if (Math.random() < dt * 14) {
        const a = Math.random() * TAU, d = Math.random() * s.r * 0.8;
        const q = this.P(P_SMOKE, s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, rand(-18, 18), rand(-18, 18), rand(1.2, 2.4), rand(16, 30), 'rgba(190,200,205,0.28)');
        if (q) q.grow = 36;
      }
      if (s.t >= s.dur) this.smokes.splice(i, 1);
    }
  }

  private updateFires(dt: number) {
    const p = this.player;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t += dt;
      f.tick -= dt;
      if (Math.random() < dt * 30) {
        const a = Math.random() * TAU, d = Math.random() * f.r;
        const q = this.P(P_FIRE, f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, rand(-20, 20), rand(-20, 20), rand(0.3, 0.7), rand(8, 18), Math.random() < 0.5 ? '#ff8a3c' : '#ffd166');
        if (q) q.grow = -12;
      }
      if (f.tick <= 0) {
        f.tick = 0.5;
        const dmg = THROWABLES.fire.damage;
        // Napalm strips from the airbase boss burn only the player's side.
        if (!f.hostile) for (const e of this.enemies) {
          if (e.dead || Math.hypot(e.x - f.x, e.y - f.y) > f.r + e.r) continue;
          this.damageEnemy(e, dmg, e.x - f.x, e.y - f.y, false, e.x, e.y - 10, true, 0, 'weapon', f.throwable);
        }
        if (!p.dead && this.mode !== 'demo' && Math.hypot(p.x - f.x, p.y - f.y) < f.r + p.r) {
          if (this.activeVehicle && this.activeVehicle.altitude <= 26) this.damageVehicle(this.activeVehicle, dmg * .45, false, f.x, f.y);
          else this.damagePlayer(dmg * (f.hostile ? 0.7 : 0.45), f.x, f.y);
        }
      }
      if (f.t >= f.dur) this.fires.splice(i, 1);
    }
  }

  private updateBooms(dt: number) {
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const b = this.booms[i];
      b.t -= dt;
      if (b.t <= 0) { this.booms.splice(i, 1); this.explode(b.x, b.y, b.r, b.dmg, b.hostile === true, b.playerCredit, b.bullet); }
    }
  }

  /** 冰霜地雷：布设后短暂武装，玩家靠近即引爆（只伤玩家一侧）。 */
  private updateMines(dt: number) {
    const p = this.player;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.t += dt;
      if (m.arm > 0) { m.arm -= dt; continue; }
      if (!p.dead && this.mode !== 'demo' && Math.hypot(p.x - m.x, p.y - m.y) < m.r) {
        this.mines.splice(i, 1);
        this.text(m.x, m.y - 40, `${m.label ?? '冰雷'}引爆！`, '#9fe6ff', 18, true);
        this.explode(m.x, m.y, m.r, 34, true);
        for (let q = 0; q < 10; q++) {
          const a = Math.random() * TAU, sp = rand(40, 180);
          const pt = this.P(P_SPARK, m.x, m.y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.3, 0.6), rand(2, 4), '#8fdcff');
          if (pt) pt.drag = 3;
        }
      } else if (m.t > 22) {
        this.mines.splice(i, 1);
      }
    }
  }

  /** 冰墙寿命与碎裂特效。 */
  private updateIcewalls(dt: number) {
    for (let i = this.icewalls.length - 1; i >= 0; i--) {
      const w = this.icewalls[i];
      w.life -= dt;
      if (w.life <= 0) w.dead = true;
      if (w.dead) {
        this.puff(w.x, w.y, 4, 'rgba(93,145,160,0.42)', 5, 54, .22);
        this.icewalls.splice(i, 1);
      }
    }
  }

  /** Push a circle body out of every live ice wall (they are not in the static grid). */
  private resolveIcewalls(body: { x: number; y: number }, r: number) {
    for (const w of this.icewalls) {
      if (w.dead) continue;
      const dx = body.x - w.x, dy = body.y - w.y;
      const rr = r + w.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 1e-8) continue;
      const d = Math.sqrt(d2);
      const push = rr - d;
      body.x += (dx / d) * push;
      body.y += (dy / d) * push;
    }
  }

  /** Bullet vs ice wall: returns the closest live wall the segment crosses, or null. */
  private raycastIcewalls(x0: number, y0: number, x1: number, y1: number, out: { w: Icewall; t: number }): boolean {
    const dx = x1 - x0, dy = y1 - y0;
    let best: Icewall | null = null;
    let bestT = 2;
    for (const w of this.icewalls) {
      if (w.dead) continue;
      const t = segCircle(x0, y0, dx, dy, w.x, w.y, w.r);
      if (t >= 0 && t < bestT) { bestT = t; best = w; }
    }
    if (best) { out.w = best; out.t = bestT; return true; }
    return false;
  }

  explode(x: number, y: number, radius: number, dmg: number, fromEnemy = false, playerCredit = !fromEnemy, source?: KillSource) {
    const p = this.player;
    if (this.vehicles.length && dmg > 0) {
      if (this.mapId === 'vehicleRange') this.rangeHits += this.map.solids.filter(s => s.kind === 'range_target' && Math.hypot(s.x - x, s.y - y) < radius + s.r).length;
      for (const v of this.vehicles) {
        if (v.hp <= 0 || v.altitude > 26 || (fromEnemy && v !== this.activeVehicle)) continue;
        const distance = Math.hypot(v.x - x, v.y - y);
        if (distance <= radius && this.grid.los(x, y, v.x, v.y, F_SIGHT)) this.damageVehicle(v, dmg * (1 - .65 * distance / radius), playerCredit, x, y);
      }
    }
    if (dmg > 0 && !fromEnemy) for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy);
      if (d > radius + e.r) continue;
      if (!this.grid.los(x, y, e.x, e.y, F_SIGHT)) continue;
      const f = 1 - Math.max(0, d - e.r) / radius;
      const nd = d || 1;
      this.damageEnemy(e, dmg * (0.3 + 0.7 * f), dx / nd, dy / nd, false, e.x, e.y - 8, true, 0, 'weapon', source);
    }
    if (dmg > 0 && !p.dead && this.mode !== 'demo' && !this.activeVehicle) {
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
      if (d < radius + p.r && this.grid.los(x, y, p.x, p.y, F_SIGHT)) {
        const f = 1 - Math.max(0, d - p.r) / radius;
        const nd = d || 1;
        const trait = p.character.trait;
        const resistance = trait.type === 'explosionResistance' ? 1 - trait.value : 1;
        this.damagePlayer(dmg * 0.55 * (0.3 + 0.7 * f) * resistance, x, y);
        p.kvx += (dx / nd) * 420 * f; p.kvy += (dy / nd) * 420 * f;
      }
    }
    for (const b of this.barrels) {
      if (b.dead) continue;
      if (Math.hypot(b.x - x, b.y - y) < radius + 18) { b.dead = true; this.booms.push({ x: b.x, y: b.y, t: 0.12 + Math.random() * 0.1, r: 150, dmg: 130, playerCredit }); }
    }
    // Explosions shatter ice walls caught in the blast.
    for (const w of this.icewalls) {
      if (w.dead || Math.hypot(w.x - x, w.y - y) > radius + w.r) continue;
      w.hp -= dmg;
      if (w.hp <= 0) w.dead = true;
    }
    this.lights.push({ x, y, r: radius * 2.6, color: '#ff9a3c', life: 0.4, max: 0.4 });
    const core = this.P(P_FIRE, x, y, 0, 0, 0.18, radius * 0.9, '#dc772b');
    if (core) core.grow = -radius * 2;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU, sp = rand(60, 330);
      const q = this.P(P_FIRE, x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.25, 0.55), rand(14, 30), i % 3 === 0 ? '#ffd166' : '#ff7b2e');
      if (q) { q.drag = 5; q.grow = -20; }
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * TAU, sp = rand(30, 160);
      const q = this.P(P_SMOKE, x + rand(-20, 20), y + rand(-20, 20), Math.cos(a) * sp, Math.sin(a) * sp, rand(0.9, 1.8), rand(14, 26), 'rgba(70,66,62,0.55)');
      if (q) { q.drag = 3; q.grow = 34; }
    }
    this.sparks(x, y, 26, '#ffcf6a', 0, TAU, 620);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU, sp = rand(120, 380);
      const q = this.P(P_DEBRIS, x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.8, 1.6), rand(2, 4.5), '#3a332c');
      if (q) { q.z = 4; q.vz = rand(150, 360); q.vr = rand(-15, 15); }
    }
    const ring = this.P(P_RING, x, y, 0, 0, 0.35, 20, 'rgba(255,230,190,0.85)');
    if (ring) ring.grow = radius * 3.6;
    this.decals.push({ x, y, r: radius * 0.55, rot: Math.random() * TAU });
    if (this.decals.length > 30) this.decals.shift();
    const pd = Math.hypot(p.x - x, p.y - y);
    if (this.mode !== 'demo') {
      this.addTrauma(Math.max(0, 0.85 - pd / 1100));
      this.cam.punch = Math.max(this.cam.punch, 0.05 * Math.max(0, 1 - pd / 900));
    }
    this.sfx.play('explosion', x, y, 1.3);
    this.makeNoise(x, y, 900);
  }

  // ---------------------------------------------------------------- fx & camera
  private updateFx(dt: number, rawDt: number) {
    this.waveT -= dt;
    for (const v of this.vehicles) {
      if (!v.wreck) continue;
      const wreck = v.wreck;
      const previousAge = wreck.age;
      wreck.age += rawDt;
      for (const part of wreck.fragments) this.updateVehicleFragment(part, rawDt);
      if (v.altitude > 0) {
        v.x = clamp(v.x + Math.cos(v.heading) * wreck.drift * rawDt, 35, this.map.w - 35);
        v.y = clamp(v.y + Math.sin(v.heading) * wreck.drift * rawDt, 35, this.map.h - 35);
        v.heading += rawDt * 1.1;
        v.altitude = Math.max(0, v.altitude - (62 + wreck.age * 210) * rawDt);
        if (wreck.piloted && this.player.dead) {
          this.player.x = v.x; this.player.y = v.y;
        }
        if (v.altitude === 0) this.explode(v.x, v.y, 136, 0);
      }
      if (Math.floor(wreck.age * 12) !== Math.floor(previousAge * 12)) {
        const smoke = this.P(P_SMOKE, v.x, v.y, -21, 8, 1.55, 24, '#3c3633');
        if (smoke) { smoke.z = v.altitude + 38 + 23 * (wreck.age * 5 % 1); smoke.grow = 29; }
      }
    }
    for (let i = this.bossBursts.length - 1; i >= 0; i--) {
      const burst = this.bossBursts[i];
      burst.age += dt;
      if (burst.age >= burst.duration) this.bossBursts.splice(i, 1);
    }
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const q = ps[i];
      q.life -= dt;
      if (q.life <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
      if (q.type === P_FEATHER) {
        if (q.z > 0) {
          q.vz -= 130 * dt;
          q.z += q.vz * dt;
          q.x += q.vx * dt; q.y += q.vy * dt;
          const f = Math.max(0, 1 - 2.6 * dt);
          q.vx *= f; q.vy *= f;
          q.rot += q.vr * dt;
          if (q.z <= 0) q.z = 0;
        }
      } else if (q.type === P_CASING || q.type === P_DEBRIS) {
        if (q.z > 0 || q.vz > 0) {
          q.vz -= 900 * dt;
          q.z += q.vz * dt;
          q.rot += q.vr * dt;
          if (q.z < 0) {
            q.z = 0;
            q.vz = -q.vz * 0.4;
            q.vx *= 0.5; q.vy *= 0.5;
            if (Math.abs(q.vz) < 40) q.vz = 0;
          }
        } else { const f = Math.max(0, 1 - 8 * dt); q.vx *= f; q.vy *= f; }
        q.x += q.vx * dt; q.y += q.vy * dt;
      } else {
        q.x += q.vx * dt; q.y += q.vy * dt;
        if (q.drag) { const f = Math.max(0, 1 - q.drag * dt); q.vx *= f; q.vy *= f; }
        if (q.grow) q.size = Math.max(0.1, q.size + q.grow * dt);
        q.rot += q.vr * dt;
      }
    }
    const ts = this.texts;
    for (let i = ts.length - 1; i >= 0; i--) {
      const t = ts[i];
      t.life -= rawDt;
      t.y += t.vy * rawDt;
      t.vy *= Math.max(0, 1 - 3 * rawDt);
      if (t.life <= 0) ts.splice(i, 1);
    }
    for (let i = this.lights.length - 1; i >= 0; i--) { const l = this.lights[i]; l.life -= dt; if (l.life <= 0) this.lights.splice(i, 1); }
    for (let i = this.beams.length - 1; i >= 0; i--) { const b = this.beams[i]; b.life -= rawDt; if (b.life <= 0) this.beams.splice(i, 1); }
    for (let i = this.msgs.length - 1; i >= 0; i--) { const m = this.msgs[i]; m.t += rawDt; if (m.t > 3.4) this.msgs.splice(i, 1); }
    for (let i = this.dmgInds.length - 1; i >= 0; i--) { const d = this.dmgInds[i]; d.t -= rawDt * 1.1; if (d.t <= 0) this.dmgInds.splice(i, 1); }
    if (this.banner) { this.banner.t += rawDt; if (this.banner.t > this.banner.dur) this.banner = null; }
    if (this.killBanner) { this.killBanner.t += rawDt; if (this.killBanner.t > this.killBanner.dur) this.killBanner = null; }
    const combat = this.combatBanner;
    if (combat) {
      combat.t += rawDt;
      if (combat.t >= combat.dur) this.combatBanners.shift();
    }
    this.hitmark.t -= rawDt;
    this.flash.t -= rawDt;
    this.zoneT -= rawDt;
    this.tutorialT -= rawDt;
  }

  private updateCamera(dt: number) {
    const p = this.player, c = this.cam, inp = this.input;
    let lx = 0, ly = 0;
    if (!p.dead && !this.ended) {
      if (!inp.touchMode && inp.mouseX > -100) {
        const offset = this.groundOffset(inp.mouseX - this.viewW / 2, inp.mouseY - this.viewH / 2);
        lx = clamp(offset.x * 0.3, -220, 220);
        ly = clamp(offset.y * 0.3, -170, 170);
      } else if (inp.aimActive()) {
        lx = Math.cos(p.aim) * 110; ly = Math.sin(p.aim) * 110;
      }
    }
    const k = 1 - Math.exp(-dt * 7);
    c.x += (p.x + lx - c.x) * k;
    c.y += (p.y + ly - c.y) * k;
    c.trauma = Math.max(0, c.trauma - dt * 2.2);
    const sh = c.trauma * c.trauma * 12;
    const tt = this.realT * 40;
    c.sx = sh * (Math.sin(tt * 1.13) * 0.6 + Math.sin(tt * 2.71 + 1.3) * 0.4);
    c.sy = sh * (Math.sin(tt * 1.37 + 2.1) * 0.6 + Math.sin(tt * 2.29 + 0.7) * 0.4);
    c.kx *= Math.exp(-dt * 12); c.ky *= Math.exp(-dt * 12);
    c.punch *= Math.exp(-dt * 7);
    const zt = this.ended ? (this.outcome === 'extract' && this.endSent ? 1.12 : 1.28) : 1;
    c.endZoom += (zt - c.endZoom) * (1 - Math.exp(-dt * 2.5));
    // 狙击/精确射手举枪时抬高视野（缩小 zoom 看得更远），切回其他枪平滑恢复。
    const w = p.weapons[p.cur];
    const category = w ? weaponCategory(w.def.id) : '';
    const sniperUp = category === '狙击枪' || category === '精确射手' ? 0.78 : 1;
    c.wpnZoom += (sniperUp - c.wpnZoom) * (1 - Math.exp(-dt * 3));
    c.zoom = c.base * (1 + c.punch) * c.endZoom * c.wpnZoom;
    const hw = this.viewW / 2 / c.zoom, hh = this.viewH / 2 / c.zoom, m = 150;
    c.x = hw * 2 > this.map.w + 2 * m ? this.map.w / 2 : clamp(c.x, hw - m, this.map.w - hw + m);
    c.y = hh * 2 > this.map.h + 2 * m ? this.map.h / 2 : clamp(c.y, hh - m, this.map.h - hh + m);
  }
}
