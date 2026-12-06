import {
  ITEM_BANDAGE, ITEM_MEDKIT, LOADOUTS, THROWABLE_IDS, THROWABLE_ITEMS, THROWABLES, WEAPONS,
  armorById, weaponCategory, weaponItem, type ItemDef, type Loadout, type ThrowableId, type WeaponDef,
} from './data';

/** Weapon mods are now role-specific: a choke only fits a shotgun, blast tuning only fits a launcher. */
export type TuneType =
  | 'damage' | 'mag' | 'quick'
  | 'trigger' | 'rapid' | 'stable' | 'drum' | 'pierce' | 'overload'
  | 'choke' | 'auto'
  | 'scope' | 'match' | 'bolt'
  | 'belt'
  | 'blast' | 'heavy' | 'cluster';

/** Negative mods cost something in exchange for raw output; the UI flags them. */
export const RISKY_TUNES: ReadonlySet<TuneType> = new Set<TuneType>(['overload']);
export type ArmorTuneType = 'regen' | 'cap' | 'plate' | 'aegis';
export type SupplyKey = 'bandages' | 'medkits' | ThrowableId;

export interface GearItem {
  id: string;
  tuned: boolean;
  mods?: TuneType[];
  armorMods?: ArmorTuneType[];
}
export interface GearStack extends GearItem { count: number }
export type WeaponTuneAction =
  | { type: 'tune' | 'untune'; gear: GearItem; mod: TuneType }
  | { type: 'resetTunes'; gear: GearItem };
export interface ConsumableLoadout {
  bandages: number;
  medkits: number;
  throwables: Partial<Record<ThrowableId, number>>;
}
/** Owned supplies live in the warehouse; the loadout below is how many of them are taken on a run. */
export type SupplyStock = ConsumableLoadout;
export interface RaidGear { weapon?: GearItem; armor?: GearItem; consumables?: ConsumableLoadout }
export interface Warehouse {
  items: GearStack[];
  supplies: SupplyStock;
  selected: RaidGear;
}

export const CONSUMABLE_LIMITS = { bandages: 5, medkits: 3, perThrowable: 4, totalThrowables: 6 };

export function emptyConsumables(): ConsumableLoadout {
  return { bandages: 0, medkits: 0, throwables: {} };
}

function normalizeCounts(value: unknown, bandMax: number, medMax: number, throwMax: number, throwBudget: number): ConsumableLoadout {
  const raw = value && typeof value === 'object' ? value as Partial<ConsumableLoadout> : {};
  const whole = (n: unknown, max: number) => Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n as number))) : 0;
  const out = emptyConsumables();
  out.bandages = whole(raw.bandages, bandMax);
  out.medkits = whole(raw.medkits, medMax);
  let budget = throwBudget;
  const src = raw.throwables && typeof raw.throwables === 'object' ? raw.throwables as Record<string, unknown> : {};
  for (const id of THROWABLE_IDS) {
    const n = Math.min(budget, whole(src[id], throwMax));
    if (n > 0) { out.throwables[id] = n; budget -= n; }
  }
  return out;
}

/** Clamp saved or edited counts so a custom kit can never exceed its carry limits. */
export function normalizeConsumables(value: unknown): ConsumableLoadout {
  return normalizeCounts(value, CONSUMABLE_LIMITS.bandages, CONSUMABLE_LIMITS.medkits, CONSUMABLE_LIMITS.perThrowable, CONSUMABLE_LIMITS.totalThrowables);
}

/** Stored supplies have no per-run cap, only a sanity ceiling for corrupted saves. */
export function normalizeSupplies(value: unknown): SupplyStock {
  return normalizeCounts(value, 9999, 9999, 9999, 9999);
}

/** A carried supply can never exceed what is actually in the warehouse. */
export function clampCarryToStock(carry: ConsumableLoadout, stock: SupplyStock): ConsumableLoadout {
  const out = emptyConsumables();
  out.bandages = Math.min(carry.bandages, stock.bandages);
  out.medkits = Math.min(carry.medkits, stock.medkits);
  let budget = CONSUMABLE_LIMITS.totalThrowables;
  for (const id of THROWABLE_IDS) {
    const n = Math.min(carry.throwables[id] ?? 0, stock.throwables[id] ?? 0, CONSUMABLE_LIMITS.perThrowable, budget);
    if (n > 0) { out.throwables[id] = n; budget -= n; }
  }
  return normalizeConsumables(out);
}

export function supplyDef(key: SupplyKey): ItemDef {
  if (key === 'bandages') return ITEM_BANDAGE;
  if (key === 'medkits') return ITEM_MEDKIT;
  return THROWABLE_ITEMS.find((item) => item.throwable === key) ?? ITEM_BANDAGE;
}

export function stockOf(stock: SupplyStock | undefined, key: SupplyKey): number {
  if (!stock) return 0;
  if (key === 'bandages') return stock.bandages;
  if (key === 'medkits') return stock.medkits;
  return stock.throwables[key] ?? 0;
}

export function changeSupply(stock: SupplyStock, key: SupplyKey, delta: number): SupplyStock {
  const next = normalizeSupplies(stock);
  const value = Math.max(0, stockOf(next, key) + delta);
  if (key === 'bandages') next.bandages = value;
  else if (key === 'medkits') next.medkits = value;
  else if (value > 0) next.throwables[key] = value;
  else delete next.throwables[key];
  return next;
}

/** Reserve carried supplies when deploying, and give them back on a successful extraction. */
export function moveSupplies(stock: SupplyStock, carry: ConsumableLoadout, sign: 1 | -1): SupplyStock {
  let next = changeSupply(stock, 'bandages', sign * carry.bandages);
  next = changeSupply(next, 'medkits', sign * carry.medkits);
  for (const id of THROWABLE_IDS) next = changeSupply(next, id, sign * (carry.throwables[id] ?? 0));
  return next;
}

export function consumableCount(c: ConsumableLoadout | undefined): number {
  if (!c) return 0;
  return c.bandages + c.medkits + THROWABLE_IDS.reduce((sum, id) => sum + (c.throwables[id] ?? 0), 0);
}

export function consumableCost(c: ConsumableLoadout | undefined): number {
  if (!c) return 0;
  let total = c.bandages * ITEM_BANDAGE.value + c.medkits * ITEM_MEDKIT.value;
  for (const item of THROWABLE_ITEMS) total += (c.throwables[item.throwable!] ?? 0) * item.value;
  return total;
}

export const WAREHOUSE_KIT = 'warehouse';
export const TUNE_TYPES: TuneType[] = [
  'damage', 'mag', 'quick',
  'trigger', 'rapid', 'stable', 'drum', 'pierce', 'overload',
  'choke', 'auto', 'scope', 'match', 'bolt', 'belt',
  'blast', 'heavy', 'cluster',
];

export const TUNE_LABELS: Record<TuneType, string> = {
  damage: '高装药', mag: '扩容弹匣', quick: '快速弹夹',
  trigger: '轻量扳机', rapid: '轻量复进', stable: '稳定枪机', drum: '扩容弹鼓', pierce: '穿甲弹', overload: '过载枪机',
  choke: '收束器', auto: '自动化枪机',
  scope: '战术准镜', match: '竞赛枪管', bolt: '快拉枪机',
  belt: '弹链箱',
  blast: '高爆战斗部', heavy: '重型弹头', cluster: '集束弹头',
};
export const TUNE_DESCS: Record<TuneType, string> = {
  damage: '伤害 +25% · 爆炸伤害 +25%',
  mag: '弹匣容量 +50%',
  quick: '装填时间 −40%',
  trigger: '射速 +30%（手枪专属）',
  rapid: '射速 +20%',
  stable: '后坐 −35% · 镜头震动 −20%',
  drum: '弹匣容量 +100%（冲锋枪/霰弹/机枪专属）',
  pierce: '穿透 +2',
  overload: '射速 +40%，但每发有 8% 概率卡壳空放（高风险）',
  choke: '散布 −45%（霰弹枪专属）',
  auto: '射速 ×1.8 · 单发伤害 −25% · 散布 +15%（霰弹枪转全自动）',
  scope: '散布 −40% · 射程 +15%',
  match: '伤害 +18% · 射程 +8%（狙击/精确射手专属）',
  bolt: '射速 +35% · 装填 −20%（狙击/精确射手专属）',
  belt: '弹匣容量 +75%（机枪专属）',
  blast: '爆炸伤害 +40% · 范围 +15%',
  heavy: '直击伤害 +60% · 爆炸伤害 +15%',
  cluster: '爆炸范围 +45% · 爆炸伤害、直击 −15%',
};
export const TUNE_TAGS: Record<TuneType, string> = {
  damage: '伤害+25%', mag: '弹匣+50%', quick: '装填−40%',
  trigger: '射速+30%', rapid: '射速+20%', stable: '后坐−35%', drum: '弹匣+100%', pierce: '穿透+2', overload: '射速+40%·会卡壳',
  choke: '散布−45%', auto: '全自动', scope: '准镜', match: '伤害+18%', bolt: '射速+35%',
  belt: '弹匣+75%', blast: '爆炸+40%', heavy: '直击+60%', cluster: '范围+45%',
};

export interface WeaponCombo { id: string; name: string; desc: string }

/** Combos fire when two specific mods share a gun — the reason to build around one weapon. */
export const WEAPON_COMBOS: { combo: WeaponCombo; needs: TuneType[] }[] = [
  { combo: { id: 'barrage', name: '弹幕模式', desc: '弹丸 +1 · 散布 −15%' }, needs: ['auto', 'drum'] },
  { combo: { id: 'mark', name: '精准连射', desc: '射速额外 +10%' }, needs: ['scope', 'rapid'] },
  { combo: { id: 'hunt', name: '猎杀节奏', desc: '装填额外 −10%' }, needs: ['match', 'bolt'] },
  { combo: { id: 'focus', name: '聚能弹头', desc: '爆炸额外 +10%' }, needs: ['blast', 'heavy'] },
  { combo: { id: 'hold', name: '定点压制', desc: '压制时长 +0.4 秒' }, needs: ['belt', 'stable'] },
];

/** Combo unlocked by the installed mods, if any. */
export function weaponCombo(mods: TuneType[]): WeaponCombo | undefined {
  const set = new Set(mods);
  return WEAPON_COMBOS.find((row) => row.needs.every((m) => set.has(m)))?.combo;
}

export const ARMOR_TUNE_TYPES: ArmorTuneType[] = ['regen', 'cap', 'plate', 'aegis'];
export const ARMOR_TUNE_LABELS: Record<ArmorTuneType, string> = {
  regen: '自修复涂层', cap: '强化框架', plate: '复合插板', aegis: '破甲应急',
};
export const ARMOR_TUNE_DESCS: Record<ArmorTuneType, string> = {
  regen: '脱战 4 秒后每秒恢复 5 点护甲',
  cap: '护甲上限 +25%',
  plate: '护甲吸收比例 60% → 78%',
  aegis: '护甲打空时免疫伤害 1.2 秒（CD 10 秒）',
};
export const ARMOR_TUNE_TAGS: Record<ArmorTuneType, string> = {
  regen: '自动回甲', cap: '上限+25%', plate: '吸收78%', aegis: '破甲无敌',
};

const weaponId = (id: string) => id.startsWith('w_') ? id.slice(2) : id;

export const WEAPON_CACHE_LOOT: readonly (readonly [string, number])[] = [
  ['smg', 20], ['mp9', 14], ['shotgun', 15], ['rifle', 16], ['ak', 13],
  ['lmg', 7], ['sniper', 5], ['dmr', 4.5],
  ['m1911', 8], ['revolver', 6], ['s12k', 7], ['mini14', 5], ['sr25', 3.5], ['m79', 3], ['m32', 1.5],
  ['glock', 3], ['magnum', 1.2], ['scraplauncher', 3.2],
  ['aug', 6], ['famas', 5], ['qbz', 2.5],
];

/**
 * Each family gets a short list with a clear identity instead of the old
 * one-size-fits-all spread. Universal picks stay (damage/mag/reload) so any gun
 * can still be pushed toward DPS, but the rest is what makes the class feel unique.
 */
export function tunesForWeapon(id: string): TuneType[] {
  const w = WEAPONS[weaponId(id)];
  if (!w) return [];
  const category = weaponCategory(weaponId(id));
  const common: TuneType[] = ['damage', 'mag', 'quick'];
  if (w.lootAmmo) return common;
  if (w.blast) return [...common, 'blast', 'heavy', 'cluster'];
  if (category === '手枪') return [...common, 'trigger'];
  if (category === '霰弹枪') return [...common, 'choke', 'auto', 'drum'];
  if (category === '狙击枪' || category === '精确射手') return [...common, 'scope', 'match', 'bolt', 'pierce'];
  if (category === '机枪') return [...common, 'belt', 'stable', 'pierce', 'overload'];
  if (category === '冲锋枪') return [...common, 'rapid', 'stable', 'drum', 'overload'];
  return [...common, 'scope', 'rapid', 'pierce', 'overload'];
}

/** Every weapon can take two mods; legendary guns get a third slot. */
export function modSlots(id: string): number {
  const def = WEAPONS[weaponId(id)];
  return def && def.rarity >= 4 ? 3 : 2;
}

/** Higher armour tiers get a third modification slot. */
export function armorModSlots(id: string): number {
  return /armor[56]$/.test(id) ? 3 : 2;
}

/** Older saves stored a single `mod`; everything now reads through this. */
export function gearMods(item: GearItem | undefined): TuneType[] {
  if (!item) return [];
  const def = WEAPONS[weaponId(item.id)];
  if (!def) return [];
  const legacy = (item as GearItem & { mod?: TuneType }).mod;
  const allowed = tunesForWeapon(item.id);
  const list = Array.isArray(item.mods) ? item.mods : legacy ? [legacy] : [];
  return list.filter((mod, i) => allowed.includes(mod) && list.indexOf(mod) === i).slice(0, modSlots(item.id));
}

export function armorModsOf(item: GearItem | undefined): ArmorTuneType[] {
  if (!item || !armorById(item.id)) return [];
  const list = Array.isArray(item.armorMods) ? item.armorMods : [];
  return list.filter((mod, i) => ARMOR_TUNE_TYPES.includes(mod) && list.indexOf(mod) === i).slice(0, armorModSlots(item.id));
}

function listKey(list: readonly string[] | undefined): string {
  return [...(list ?? [])].sort().join('+');
}

export function modsKey(mods: readonly TuneType[] | undefined): string {
  return listKey(mods);
}

export function changeWeaponMods(source: GearItem, action: WeaponTuneAction): GearItem | undefined {
  if (gearDef(source.id)?.kind !== 'weapon') return;
  const installed = gearMods(source);
  let mods: TuneType[];
  if (action.type === 'tune') {
    if (!tunesForWeapon(source.id).includes(action.mod) || installed.includes(action.mod) || installed.length >= modSlots(source.id)) return;
    mods = [...installed, action.mod];
  } else {
    mods = action.type === 'resetTunes' ? [] : installed.filter((mod) => mod !== action.mod);
    if (mods.length === installed.length) return;
  }
  return { id: source.id, tuned: mods.length > 0, ...(mods.length ? { mods } : {}) };
}

export function gearLabel(item: GearItem | undefined): string {
  if (!item) return '';
  return [...gearMods(item).map((mod) => TUNE_LABELS[mod]), ...armorModsOf(item).map((mod) => ARMOR_TUNE_LABELS[mod])].join(' · ');
}

export function modWeapon(base: WeaponDef, mods: TuneType[]): WeaponDef {
  const def: WeaponDef = { ...base, blast: base.blast ? { ...base.blast } : undefined };
  for (const mod of mods) {
    if (mod === 'damage') { def.dmg *= 1.25; if (def.blast) def.blast.dmg *= 1.25; }
    else if (mod === 'mag') def.mag = Math.round(def.mag * 1.5);
    else if (mod === 'quick') def.reload *= 0.6;
    else if (mod === 'trigger') def.rate *= 1.3;
    else if (mod === 'rapid') def.rate *= 1.2;
    else if (mod === 'stable') { def.kick *= 0.65; def.shake *= 0.8; }
    else if (mod === 'drum') def.mag = Math.round(def.mag * 2);
    else if (mod === 'pierce') def.pierce += 2;
    else if (mod === 'choke') def.spread *= 0.55;
    else if (mod === 'auto') { def.rate *= 1.8; def.dmg *= 0.75; def.spread *= 1.15; }
    else if (mod === 'scope') { def.spread *= 0.6; def.range *= 1.15; }
    else if (mod === 'match') { def.dmg *= 1.18; def.range *= 1.08; }
    else if (mod === 'bolt') { def.rate *= 1.35; def.reload *= 0.8; }
    else if (mod === 'belt') def.mag = Math.round(def.mag * 1.75);
    else if (mod === 'overload') { def.rate *= 1.4; def.jamChance = (def.jamChance ?? 0) + 0.08; }
    else if (mod === 'blast' && def.blast) { def.blast.dmg *= 1.4; def.blast.radius *= 1.15; }
    else if (mod === 'heavy') { def.dmg *= 1.6; if (def.blast) def.blast.dmg *= 1.15; }
    else if (mod === 'cluster' && def.blast) { def.blast.radius *= 1.45; def.blast.dmg *= 0.85; def.dmg *= 0.85; }
  }
  // Mod combos: two specific mods on the same gun unlock an extra perk and tag the weapon.
  const combo = weaponCombo(mods);
  if (combo) {
    def.combo = combo.id;
    if (combo.id === 'barrage') { def.pellets += 1; def.spread *= 0.85; }
    else if (combo.id === 'mark') def.rate *= 1.1;
    else if (combo.id === 'hunt') def.reload *= 0.9;
    else if (combo.id === 'focus' && def.blast) def.blast.dmg *= 1.1;
  }
  return def;
}

/** Weapon with the given mods applied, or the untouched definition. */
export function gunWithMods(id: string, mods: TuneType[]): WeaponDef | undefined {
  const base = WEAPONS[weaponId(id)];
  return base ? modWeapon(base, mods) : undefined;
}

/** Raw armour rating after the cap mod, before character scaling. */
export function armorValue(base: number, mods: ArmorTuneType[]): number {
  return mods.includes('cap') ? Math.round(base * 1.25) : base;
}

/** Combat-only armour traits; applied to the player at raid start. */
export function armorCombatStats(mods: ArmorTuneType[]) {
  return {
    regen: mods.includes('regen') ? 5 : 0,
    absorb: mods.includes('plate') ? 0.78 : 0.6,
    aegis: mods.includes('aegis') ? 1.2 : 0,
  };
}

export function gearDef(id: string): ItemDef | undefined {
  const weapon = weaponId(id);
  if (id.startsWith('w_') && WEAPONS[weapon]) return weaponItem(weapon);
  return armorById(id);
}

export function sameGear(a: GearItem | undefined, b: GearItem) {
  return a?.id === b.id && a.tuned === b.tuned
    && listKey(gearMods(a)) === listKey(gearMods(b))
    && listKey(armorModsOf(a)) === listKey(armorModsOf(b));
}

export function availableGear(warehouse: Warehouse): RaidGear {
  const { items, supplies, selected } = warehouse;
  const armed = raidGearItems(selected).every((gear) => items.some((item) => sameGear(gear, item)));
  const consumables = clampCarryToStock(normalizeConsumables(selected.consumables), normalizeSupplies(supplies));
  if (armed) return { ...selected, consumables };
  // A lost weapon must not silently erase the consumable part of a custom kit.
  return consumableCount(consumables) > 0 ? { consumables } : {};
}

export function raidGearItems(gear: RaidGear): GearItem[] {
  return [gear.weapon, gear.armor].filter((item): item is GearItem => !!item);
}

export function warehouseLoadout(gear: RaidGear): Loadout {
  const weapon = gear.weapon ? gearDef(gear.weapon.id)?.weapon : undefined;
  const c = normalizeConsumables(gear.consumables);
  const parts: string[] = [];
  if (c.bandages) parts.push(`绷带×${c.bandages}`);
  if (c.medkits) parts.push(`急救针×${c.medkits}`);
  for (const id of THROWABLE_IDS) if (c.throwables[id]) parts.push(`${THROWABLES[id].name}×${c.throwables[id]}`);
  const armorGear = gear.armor;
  const baseArmor = armorGear ? gearDef(armorGear.id)?.armor ?? 0 : 0;
  return {
    ...LOADOUTS[0], id: WAREHOUSE_KIT, name: '自定义配装',
    tag: '仓库', desc: parts.length ? parts.join(' · ') : '仅携带入库装备',
    // Consumables are bought into the warehouse; taking them on a raid is free.
    cost: 0,
    primary: weapon && weapon !== 'pistol' ? weapon : null,
    armor: armorGear ? armorValue(baseArmor, armorModsOf(armorGear)) : 0,
    bandages: c.bandages, medkits: c.medkits, throwables: c.throwables,
  };
}

export function hasWarehouseLoadout(gear: RaidGear) {
  return raidGearItems(gear).length > 0 || consumableCount(gear.consumables) > 0;
}

export function changeStock(items: GearStack[], gear: GearItem, delta: number): GearStack[] {
  const existing = items.find((item) => sameGear(gear, item));
  const mods = gearMods(gear), armorMods = armorModsOf(gear);
  const entry: GearItem = {
    id: gear.id, tuned: mods.length > 0 || armorMods.length > 0,
    ...(mods.length ? { mods } : {}), ...(armorMods.length ? { armorMods } : {}),
  };
  if (!existing) return delta > 0 ? [...items, { ...entry, count: delta }] : items;
  const count = existing.count + delta;
  return items.flatMap((item) => item !== existing ? [item] : count > 0 ? [{ ...item, count }] : []);
}

const TUNE_PRICE_PERCENT: Record<TuneType | ArmorTuneType, number> = {
  damage: 36, match: 28, mag: 18, belt: 27, drum: 37,
  rapid: 22, trigger: 30, bolt: 40, overload: 46, auto: 44,
  quick: 32, stable: 20, pierce: 26, choke: 24, scope: 23,
  blast: 42, heavy: 50, cluster: 34,
  regen: 22, cap: 30, plate: 37, aegis: 46,
};

export function tuningPrice(item: ItemDef, mod: TuneType | ArmorTuneType) {
  // Scale cheap weapons too, so rounding cannot collapse two tuning tiers.
  return Math.ceil(Math.max(10000, item.value) * TUNE_PRICE_PERCENT[mod] / 10000) * 100;
}

/** Selling recoups half of the current base and installed tuning value. */
export function gearSellPrice(gear: GearItem): number {
  const def = gearDef(gear.id);
  if (!def) return 0;
  const mods = [...gearMods(gear), ...armorModsOf(gear)];
  return Math.round((def.value + mods.reduce((total, mod) => total + tuningPrice(def, mod), 0)) * 0.5);
}

export function supplySellPrice(key: SupplyKey): number {
  return Math.round(supplyDef(key).value * 0.5);
}

function readGear(value: unknown): GearItem | undefined {
  if (!value || typeof value !== 'object') return;
  const gear = value as Partial<GearItem> & { mod?: TuneType };
  if (typeof gear.id !== 'string' || typeof gear.tuned !== 'boolean') return;
  const def = gearDef(gear.id);
  if (!def) return;
  const mods = gearMods(gear as GearItem), armorMods = armorModsOf(gear as GearItem);
  return {
    id: gear.id, tuned: mods.length > 0 || armorMods.length > 0,
    ...(mods.length ? { mods } : {}), ...(armorMods.length ? { armorMods } : {}),
  };
}

export function readWarehouse(value: unknown): Warehouse {
  const raw = value && typeof value === 'object' ? value as Partial<Warehouse> : {};
  let items: GearStack[] = [];
  for (const row of Array.isArray(raw.items) ? raw.items : []) {
    const item = readGear(row);
    if (item && Number.isSafeInteger(row.count) && row.count > 0) items = changeStock(items, item, row.count);
  }
  // Old saves have no supply field; seed a small starter kit so the buy/carry loop works.
  const supplies = raw.supplies === undefined ? starterSupplies() : normalizeSupplies(raw.supplies);
  const weapon = readGear(raw.selected?.weapon), armor = readGear(raw.selected?.armor);
  const consumables = clampCarryToStock(normalizeConsumables(raw.selected?.consumables), supplies);
  return {
    items,
    supplies,
    selected: {
      weapon: weapon && gearDef(weapon.id)?.kind === 'weapon' ? weapon : undefined,
      armor: armor && gearDef(armor.id)?.kind === 'armor' ? armor : undefined,
      consumables,
    },
  };
}

/** Starter supply stock so the buy/sell loop is usable before the first successful raid. */
export function starterSupplies(): SupplyStock {
  return { bandages: 3, medkits: 1, throwables: { grenade: 2 } };
}
