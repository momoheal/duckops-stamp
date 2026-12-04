import { useRef, useState } from 'react';
import {
  ARMORS, ITEM_BANDAGE, ITEM_MEDKIT, RARITY_COLORS, RARITY_NAMES, THROWABLE_IDS, THROWABLES,
  UPGRADE_INFO, UPGRADE_MAX, WEAPONS, characterArmor, fmtMoney, getCharacter,
  weaponCategory, weaponItem, weaponPassiveLabel, weaponTrait, upgradePrice, upgradeValue,
  type ItemDef, type UpgradeKey, type WeaponDef,
} from '../game/data';
import type { SaveData } from '../game/storage';
import {
  ARMOR_TUNE_DESCS, ARMOR_TUNE_LABELS, ARMOR_TUNE_TAGS, ARMOR_TUNE_TYPES, CONSUMABLE_LIMITS,
  TUNE_DESCS, TUNE_LABELS, TUNE_TAGS, armorModsOf, armorModSlots, armorValue, consumableCount,
  gearDef, gearLabel, gearMods, gearSellPrice, gunWithMods, modSlots, modsKey, normalizeConsumables,
  normalizeSupplies, RISKY_TUNES, sameGear, supplySellPrice, tuningPrice, tunesForWeapon, weaponCombo,
  type ArmorTuneType, type GearItem, type SupplyKey, type TuneType, type WeaponTuneAction,
} from '../game/warehouse';
import LobbyDialog from './LobbyDialog';
import PageControls from './PageControls';
import { useLocale } from '../i18n';
import { cn } from '../utils/cn';
import GearIcon from './GearIcon';
import GunPreview3D from './GunPreview3D';
import ArmorPreview3D from './ArmorPreview3D';
import { supplyIcon } from '../game/supply-icons';

export type WarehouseAction =
  | { type: 'select'; slot: 'weapon' | 'armor'; gear?: GearItem }
  | { type: 'consumable'; key: SupplyKey; delta: number }
  | { type: 'buy'; id: string }
  | { type: 'sell'; target: { kind: 'gear'; gear: GearItem } | { kind: 'supply'; key: SupplyKey } }
  | WeaponTuneAction
  | { type: 'tuneArmor'; gear: GearItem; mod: ArmorTuneType }
  | { type: 'upgrade'; key: UpgradeKey };

// Red-tier guns are boss trophies and never appear in the shop.
const shopCatalog: ItemDef[] = [
  ...Object.keys(WEAPONS).filter((id) => WEAPONS[id].rarity < 5).map(weaponItem),
  ...ARMORS,
].sort((a, b) => a.value - b.value);
type Tab = 'owned' | 'supplies' | 'shop' | 'upgrade';
type SortBy = 'value' | 'rarity' | 'name';
const UPGRADE_KEYS: UpgradeKey[] = ['capacity', 'rollCd', 'speed'];
const CATEGORIES = ['全部', '手枪', '冲锋枪', '霰弹枪', '突击步枪', '精确射手', '狙击枪', '机枪', '发射器', '护甲'];
const SHOP_FILTERS = ['全部', '武器', '护甲'];

/** Compact stat grid; values changed by a mod are highlighted. */
export function WeaponStats({ base, tuned }: { base: WeaponDef; tuned: WeaponDef }) {
  const cells: { label: string; value: string; changed: boolean }[] = [
    { label: '伤害', value: `${Math.round(tuned.dmg)}`, changed: tuned.dmg !== base.dmg },
    { label: '射速', value: `${Math.round(tuned.rate * 60)} RPM`, changed: tuned.rate !== base.rate },
    { label: '弹匣', value: `${tuned.mag} 发`, changed: tuned.mag !== base.mag },
    { label: '散布', value: tuned.spread.toFixed(3), changed: tuned.spread !== base.spread },
    { label: '装填', value: `${tuned.reload.toFixed(1)} 秒`, changed: tuned.reload !== base.reload },
    { label: '穿透', value: `${tuned.pierce}`, changed: tuned.pierce !== base.pierce },
  ];
  if (tuned.jamChance) cells.push({ label: '卡壳', value: `${Math.round(tuned.jamChance * 100)}%`, changed: true });
  return (
    <dl className="grid grid-cols-3 gap-1" aria-label="武器属性">
      {cells.map((cell) => (
        <div key={cell.label} className="rounded bg-white/5 px-1.5 py-1">
          <dt className="text-[11px] leading-tight text-white/50">{cell.label}</dt>
          <dd className={cn('font-num text-[12px] font-bold leading-tight', cell.changed ? 'text-[#9fe6ff]' : 'text-white/85')}>{cell.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Armory({ save, onAction, onClose, mode }: {
  save: SaveData;
  onAction: (action: WarehouseAction) => void;
  onClose: () => void;
  mode: 'inventory' | 'loadout';
}) {
  const [tab, setTab] = useState<Tab>('owned');
  const [category, setCategory] = useState('全部');
  const [shopFilter, setShopFilter] = useState('全部');
  const [sort, setSort] = useState<SortBy>('value');
  const [shopSelection, setShopSelection] = useState<string | null>(null);
  const [ownedPage, setOwnedPage] = useState(0);
  const editing = mode === 'loadout';
  const english = useLocale() === 'en';
  const body = useRef<HTMLDivElement>(null);
  const { items, selected } = save.warehouse;
  const supplies = normalizeSupplies(save.warehouse.supplies);
  const character = getCharacter(save.characterId);
  const gun = items.find((item) => sameGear(selected.weapon, item));
  const armor = items.find((item) => sameGear(selected.armor, item));
  const equippedSlots = [{ slot: 'weapon' as const, item: gun }, { slot: 'armor' as const, item: armor }];
  const carrying = normalizeConsumables(selected.consumables);
  const throwableTotal = THROWABLE_IDS.reduce((sum, id) => sum + (carrying.throwables[id] ?? 0), 0);
  const supplyRows: { key: SupplyKey; name: string; count: number; carried: number; max: number; price: number; desc: string }[] = [
    { key: 'bandages', name: '绷带', count: supplies.bandages, carried: carrying.bandages, max: CONSUMABLE_LIMITS.bandages, price: ITEM_BANDAGE.value, desc: '治疗 40 点生命' },
    { key: 'medkits', name: '急救针', count: supplies.medkits, carried: carrying.medkits, max: CONSUMABLE_LIMITS.medkits, price: ITEM_MEDKIT.value, desc: '治疗 90 点生命' },
    ...THROWABLE_IDS.map((id) => ({
      key: id as SupplyKey, name: THROWABLES[id].name,
      count: supplies.throwables[id] ?? 0, carried: carrying.throwables[id] ?? 0,
      max: CONSUMABLE_LIMITS.perThrowable, price: THROWABLES[id].value, desc: THROWABLES[id].desc,
    })),
  ];
  const tabs: { id: Tab; label: string }[] = [
    { id: 'owned', label: '装备' },
    { id: 'supplies', label: '药品与投掷物' },
    { id: 'shop', label: '商店' },
    { id: 'upgrade', label: '角色强化' },
  ];

  const ownedRows = items.filter((item) => {
    const def = gearDef(item.id);
    if (!def) return false;
    const c = def.kind === 'armor' ? '护甲' : weaponCategory(def.weapon ?? '');
    return category === '全部' || c === category;
  }).sort((a, b) => {
    const da = gearDef(a.id)!, db = gearDef(b.id)!;
    if (sort === 'name') return da.name.localeCompare(db.name, 'zh');
    if (sort === 'rarity') return db.rarity - da.rarity || db.value - da.value;
    return db.value - da.value;
  });
  const visibleCount = editing ? 2 : 4;
  const ownedPages = Math.ceil(ownedRows.length / visibleCount);
  const displayedPage = Math.min(ownedPage, Math.max(0, ownedPages - 1));
  const visibleOwned = ownedRows.slice(displayedPage * visibleCount, (displayedPage + 1) * visibleCount);

  const shopRows = shopCatalog.filter((def) => {
    if (shopFilter === '全部') return true;
    return shopFilter === '护甲' ? def.kind === 'armor' : def.kind !== 'armor';
  });
  const shopPageSize = 4;
  const shopIndex = Math.max(0, shopRows.findIndex((row) => row.id === shopSelection));
  const shopPage = Math.floor(shopIndex / shopPageSize);
  const shopItem = shopRows[shopIndex];
  const shopWeapon = shopItem?.weapon ? WEAPONS[shopItem.weapon] : undefined;
  const ownedCount = (id: string) => items.reduce((count, item) => count + (item.id === id ? item.count : 0), 0);


  function openTab(next: Tab) {
    if (next === tab) return;
    setTab(next);
    body.current?.parentElement?.scrollTo(0, 0);
  }

  function openWeaponShop() {
    setShopFilter('武器');
    openTab('shop');
  }

  return (
    <LobbyDialog variant="armory" title={editing ? '自定义配装' : '背包'} onClose={onClose}
      accessory={<span className="armory-balance" aria-live="polite"><span>可用余额</span><strong className="font-num">¥{fmtMoney(save.stash)}</strong></span>}
      toolbar={
        <div className="armory-toolbar">
          <nav className="armory-tabs" aria-label={editing ? '配装分区' : '背包分区'}>
            {tabs.filter((t) => !editing || t.id !== 'upgrade').map((t) => (
              <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => openTab(t.id)}>{t.label}</button>
            ))}
          </nav>
          {tab === 'shop' && (
            <div className="armory-shop-filters" aria-label="商店筛选" role="group">
              {SHOP_FILTERS.map((f) => (
                <button key={f} type="button" aria-pressed={shopFilter === f} className="armory-filter" onClick={() => setShopFilter(f)}>{f}</button>
              ))}
            </div>
          )}
        </div>
      }>
      <div className="armory-body" data-empty={tab === 'owned' && !items.length} ref={body}>
        {editing && tab === 'owned' && (
          <section className="armory-loadout" aria-label="本次配装">
            <div className="armory-loadout-heading">
              <h3>本次配装</h3>
              <span>携带药品/投掷物 ×{consumableCount(carrying)}</span>
            </div>
            <ul className="armory-slots">
              {equippedSlots.map(({ slot, item }) => (
                <li className="armory-slot" key={slot}>
                  {item && <GearIcon id={item.id} className="size-10 shrink-0" />}
                  <div className="min-w-0">
                    <div className="armory-slot-label">{slot === 'weapon' ? '武器' : '护甲'}</div>
                    <div className="armory-slot-value truncate">{item ? gearDef(item.id)?.name : '未配装'}</div>
                    {item && gearLabel(item) && <span className="block truncate text-[11px] text-[#a9d5cf]">{gearLabel(item)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {tab === 'supplies' ? (
          <div className="space-y-2">
            {editing && <p className="text-xs leading-relaxed text-white/65">先在仓库买入并持有药品/投掷物，再勾选本次携带量；出击时从库存扣除，成功撤离后归还并加上路上搜到的补给。投掷物携带总数上限 {CONSUMABLE_LIMITS.totalThrowables}，库存无上限。</p>}
            <ul className="armory-supply-grid grid gap-2 sm:grid-cols-2">
              {supplyRows.map((row) => {
                const noStock = row.count <= row.carried;
                const atMax = row.carried >= row.max || (row.key !== 'bandages' && row.key !== 'medkits' && throwableTotal >= CONSUMABLE_LIMITS.totalThrowables);
                return (
                  <li key={row.key} className="space-y-2 rounded-lg border border-white/10 bg-black/15 p-2.5">
                    <div className="flex items-center gap-2">
                      <img className="size-11 shrink-0" src={supplyIcon(row.key)} alt="" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-[#ffe183]">{row.name} <span className="font-num text-xs text-white/60">库存 {row.count} · 携带 {row.carried}</span></span>
                        <span className="block truncate text-[11px] text-white/60">{row.desc} · 单价 ¥{fmtMoney(row.price)}</span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" className="armory-primary" disabled={save.stash < row.price} onClick={() => onAction({ type: 'buy', id: row.key })}>买入 ¥{fmtMoney(row.price)}</button>
                      <button type="button" className="armory-quiet armory-sell" disabled={row.count <= 0} onClick={() => onAction({ type: 'sell', target: { kind: 'supply', key: row.key } })}>卖出 ¥{fmtMoney(supplySellPrice(row.key))}</button>
                      {editing && <span className="ml-auto flex items-center gap-1">
                        <button type="button" aria-label={`减少携带${row.name}`} className="armory-step" disabled={row.carried <= 0} onClick={() => onAction({ type: 'consumable', key: row.key, delta: -1 })}>−</button>
                        <span className="font-num min-w-5 text-center text-sm tabular-nums">{row.carried}</span>
                        <button type="button" aria-label={`增加携带${row.name}`} className="armory-step" disabled={noStock || atMax} onClick={() => onAction({ type: 'consumable', key: row.key, delta: 1 })}>+</button>
                      </span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : tab === 'shop' ? (
          <div className="shop-browser">
            <section className="shop-list-panel" aria-label="商店商品">
              <ul className="shop-product-list">
                {shopRows.slice(shopPage * shopPageSize, (shopPage + 1) * shopPageSize).map((def) => (
                  <li key={def.id}>
                    <button type="button" className="lobby-button shop-product"
                      aria-pressed={def.id === shopItem?.id} onClick={() => setShopSelection(def.id)}>
                      <GearIcon id={def.id} className="size-8 shrink-0" />
                      <span><strong>{def.name}</strong><small>{RARITY_NAMES[def.rarity]} · ¥{fmtMoney(def.value)} · 在库 {ownedCount(def.id)}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
              <PageControls page={shopPage} pages={Math.ceil(shopRows.length / shopPageSize)}
                onPage={(page) => setShopSelection(shopRows[page * shopPageSize].id)} />
            </section>
            {shopItem && <section className="shop-detail glass-panel" aria-label="商品详情">
              <div className="shop-exhibit">
                {shopWeapon
                  ? <GunPreview3D weaponId={shopWeapon.id} className="museum-gun" wideFraming />
                  : <ArmorPreview3D armorId={shopItem.id} className="museum-gun" />}
                <GearIcon id={shopItem.id} label={shopItem.name} className="exhibit-badge" />
              </div>
              <div className="shop-intel">
                <h3>{shopItem.name}</h3>
                <p style={{ color: RARITY_COLORS[shopItem.rarity] }}>{RARITY_NAMES[shopItem.rarity]} · 在库 {ownedCount(shopItem.id)}</p>
                {shopWeapon ? <WeaponStats base={shopWeapon} tuned={shopWeapon} /> : <p>护甲 {shopItem.armor}</p>}
                <div className="shop-purchase">
                  <strong>¥{fmtMoney(shopItem.value)}</strong>
                  <button type="button" className="armory-primary" aria-label={`购买 ${shopItem.name} ¥${fmtMoney(shopItem.value)}`}
                    disabled={save.stash < shopItem.value} onClick={() => onAction({ type: 'buy', id: shopItem.id })}>
                    {save.stash < shopItem.value ? '余额不足' : '购买'}
                  </button>
                </div>
              </div>
            </section>}
          </div>
        ) : tab === 'upgrade' ? (
          <div className="space-y-2">
            <p className="text-xs text-white/65">永久强化，对所有角色生效。等级越高，升级费用越贵。</p>
            <ul className="grid gap-2 sm:grid-cols-3">
              {UPGRADE_KEYS.map((key) => {
                const info = UPGRADE_INFO[key];
                const level = save.upgrades[key];
                const maxed = level >= UPGRADE_MAX;
                const cost = upgradePrice(key, level);
                return (
                  <li key={key} className="space-y-2 rounded-lg border border-white/10 bg-black/15 p-3">
                    <div className="flex items-center gap-2">
                      <div>
                        <div className="text-sm font-black text-[#ffe183]">{info.name}</div>
                        <div className="text-[11px] text-white/60">{info.desc}</div>
                      </div>
                    </div>
                    <div className="text-xs text-white/85">当前 <b className="font-num text-[#9fe6ff]">{upgradeValue(key, level)}</b>{!maxed && <> → <span className="font-num">{upgradeValue(key, level + 1)}</span></>}</div>
                    <div className="flex items-center gap-1.5" aria-label={`${info.name}等级 ${level} / ${UPGRADE_MAX}`}>
                      {Array.from({ length: UPGRADE_MAX }, (_, i) => (
                        <span key={i} className={cn('h-1.5 flex-1 rounded-full', i < level ? 'bg-[#ffcd65]' : 'bg-white/15')} />
                      ))}
                      <span className="ml-1 text-[11px] text-white/55">{level}/{UPGRADE_MAX}</span>
                    </div>
                    <button type="button" className="armory-primary w-full" disabled={maxed || save.stash < cost} onClick={() => onAction({ type: 'upgrade', key })}>
                      {maxed ? '已满级' : `升级 ¥${fmtMoney(cost)}`}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : items.length ? (
          <div className="space-y-3">
            <div className="armory-filters" aria-label="装备筛选" role="group">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" aria-pressed={category === c} className="armory-filter" onClick={() => { setCategory(c); setOwnedPage(0); }}>{c}</button>
              ))}
              <select aria-label="排序方式" value={sort} onChange={(e) => { setSort(e.target.value as SortBy); setOwnedPage(0); }} className="ml-auto min-h-8 rounded-md border border-white/20 bg-[#171b20] px-2 text-xs text-white/80">
                <option value="value">按价值</option>
                <option value="rarity">按稀有度</option>
                <option value="name">按名称</option>
              </select>
            </div>
            {visibleOwned.length ? (
              <>
                <ul className="armory-owned-page">
                  {visibleOwned.map((item) => {
                    const def = gearDef(item.id)!;
                    const slot: 'weapon' | 'armor' = def.kind === 'armor' ? 'armor' : 'weapon';
                    const equipped = sameGear(selected[slot], item);
                    const mods = gearMods(item);
                    const aMods = armorModsOf(item);
                    const availableMods = slot === 'weapon' ? tunesForWeapon(item.id!) : ARMOR_TUNE_TYPES;
                    const slots = slot === 'weapon' ? modSlots(item.id) : armorModSlots(item.id);
                    const activeCount = mods.length + aMods.length;
                    const full = activeCount >= slots;
                    const base = slot === 'weapon' ? WEAPONS[def.weapon!] : undefined;
                    const price = tuningPrice(def);
                    const sell = gearSellPrice(item);
                    return (
                      <li key={`${item.id}_${modsKey(mods) || 'base'}_${aMods.slice().sort().join('+') || 'plain'}`} className="armory-gear-card" data-equipped={equipped}>
                        <div className="armory-gear-line">
                          <span className="flex min-w-0 items-center gap-2">
                            <GearIcon id={def.id} className="size-10" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-black" style={{ color: RARITY_COLORS[def.rarity] }}>
                                {def.name} <span className="font-num text-xs text-white/80">×{item.count}</span>
                              </span>
                              {gearLabel(item) && <span className="block truncate text-[11px] font-bold text-[#9fe6ff]">{gearLabel(item)}</span>}
                              {(() => { const combo = weaponCombo(mods); return combo ? (
                                <span className="mt-0.5 inline-block rounded bg-[#ffd376]/20 px-1.5 py-0.5 text-[11px] font-bold text-[#ffd376]" title={combo.desc}>
                                  组合 · {combo.name}<span className="ml-1 font-normal text-[#ffe9b0]/80">{combo.desc}</span>
                                </span>
                              ) : null; })()}
                              <span className="block truncate text-xs text-white/65">
                                {RARITY_NAMES[def.rarity]}{slot === 'armor'
                                  ? ` · 护甲 ${characterArmor(character, armorValue(def.armor ?? 0, aMods))}`
                                  : ` · ${weaponCategory(def.weapon ?? '')} · ${weaponTrait(def.weapon ?? '')}`}
                              </span>
                              {slot === 'weapon' && character.specialty.categories.includes(weaponCategory(def.weapon ?? '')) && (
                                <span className="block truncate text-xs text-[#f5b82e]">武器专精</span>
                              )}
                              {slot === 'weapon' && weaponPassiveLabel(def.weapon ?? '') && (
                                <span className="block truncate text-[11px] font-bold text-[#a8e6b0]">先天 · {weaponPassiveLabel(def.weapon ?? '')}</span>
                              )}
                            </span>
                          </span>
                          {equipped && <span className="armory-equipped">已配装</span>}
                          <div className="armory-gear-actions">
                            {editing && <button type="button" className={equipped ? 'armory-quiet' : 'armory-primary'} onClick={() => onAction({ type: 'select', slot, gear: equipped ? undefined : item })}>{equipped ? '卸下' : '配装'}</button>}
                          <button type="button" className="armory-quiet armory-sell" disabled={equipped} title={equipped ? '已配装的物品无法卖出' : '卖出一件'} onClick={() => onAction({ type: 'sell', target: { kind: 'gear', gear: item } })}>卖出 ¥{fmtMoney(sell)}</button>
                          </div>
                        </div>
                        <details className="armory-details" name="armory-gear-detail">
                          <summary>
                            <span className="armory-detail-label">{slot === 'weapon' ? '属性与改造' : '护甲改装'}</span>
                            <span className="armory-detail-return">{english ? 'Back to Gear List' : '返回装备列表'}</span>
                            <span className="font-num">{activeCount}/{slots}</span>
                          </summary>
                          <div className="armory-detail-body" data-weapon={!!base}>
                            <div className="armory-detail-stats">
                              {base && <WeaponStats base={base} tuned={gunWithMods(def.weapon!, mods) ?? base} />}
                              <div className="flex items-center gap-1 text-[11px] text-white/55">
                                <span>{slot === 'weapon' ? '改造槽' : '护甲改装'}</span>
                                {Array.from({ length: slots }, (_, i) => (
                                  <span key={i} className={cn('size-2 rounded-full', i < activeCount ? 'bg-[#9fe6ff]' : 'bg-white/20')} />
                                ))}
                                {full && <span className="text-[#ffd376]">已满 · 同类改造不可重复</span>}
                              </div>
                            </div>
                            <div className="armory-detail-mods flex flex-wrap gap-1.5">
                              {slot === 'weapon' ? (availableMods as TuneType[]).map((t) => {
                                const active = mods.includes(t);
                                const disabled = active || full || save.stash < price;
                                return (
                                  <button key={t} type="button" title={TUNE_DESCS[t]} aria-pressed={active} disabled={disabled}
                                    className={cn('armory-mod', RISKY_TUNES.has(t) && 'armory-mod-risky')}
                                    onClick={() => onAction({ type: 'tune', gear: item, mod: t })}>
                                    {RISKY_TUNES.has(t) && <span className="mr-0.5 text-[#ff8a5c]">!</span>}
                                    {TUNE_LABELS[t]} <span className="font-num text-white/50">{TUNE_TAGS[t]}</span> ¥{fmtMoney(price)}
                                  </button>
                                );
                              }) : (availableMods as ArmorTuneType[]).map((t) => {
                                const active = aMods.includes(t);
                                const disabled = active || full || save.stash < price;
                                return (
                                  <button key={t} type="button" title={ARMOR_TUNE_DESCS[t]} aria-pressed={active} disabled={disabled}
                                    className="armory-mod"
                                    onClick={() => onAction({ type: 'tuneArmor', gear: item, mod: t })}>
                                    {ARMOR_TUNE_LABELS[t]} <span className="font-num text-white/50">{ARMOR_TUNE_TAGS[t]}</span> ¥{fmtMoney(price)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
                <PageControls page={displayedPage} pages={ownedPages} onPage={setOwnedPage} />
              </>
            ) : <div className="armory-empty"><p>这个分类还没有装备。</p><button type="button" className="armory-primary" onClick={openWeaponShop}>去商店买一把武器</button></div>}
          </div>
        ) : (
          <div className="armory-empty">
            <p>背包没有装备。</p>
            <button type="button" className="armory-primary" onClick={openWeaponShop}>去商店买一把武器</button>
          </div>
        )}
      </div>
    </LobbyDialog>
  );
}
