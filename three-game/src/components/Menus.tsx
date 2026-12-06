import { supplyIcon } from '../game/supply-icons';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { KIT_STYLES, LOOT_DAMAGE_CAP, THROWABLE_IDS, THROWABLES, WEAPONS, budgetLoadout, findLoadout, RARITY_COLORS, RARITY_NAMES, characterArmor, characterWeaponBonus, weaponCategory, weaponPassiveLabel, weaponTrait, fmtMoney, fmtTime, getCharacter, type CharacterId, type Loadout } from '../game/data';
import { getRaidMap, type RaidMapId } from '../game/map';
import { availableGear, gearDef, gearMods, gunWithMods, hasWarehouseLoadout, WAREHOUSE_KIT, type GearItem } from '../game/warehouse';
import type { ScoreEntry, SaveData } from '../game/storage';
import type { RaidResult } from '../game/game';
import type { AchievementId } from '../game/achievements';
import type { Sfx } from '../game/audio';
import Armory, { type WarehouseAction } from './Armory';
import WeaponMuseum from './WeaponMuseum';
import LevelPicker from './LevelPicker';
import FlipCard from './FlipCard';
import KitOptionsScroll from './KitOptionsScroll';
import settingsGear from '../assets/settings-gear-plush.webp';
import DoctrinePack from './DoctrinePack';
import LobbyDialog from './LobbyDialog';
import PageControls from './PageControls';
import { AchievementPanel, NewAchievements } from './Achievements';
import GearIcon from './GearIcon';
import GunPreview3D from './GunPreview3D';
import WeaponTuning from './WeaponTuning';
import { BudgetCrown, OperatorCarousel, tacticalClick } from './TacticalLobby';
import { weaponIconDataUrl } from '../game/gear-icons';
import { getLocale, setLocale, useLocale } from '../i18n';
import privacyPolicy from '../../../docs/release/taptap-privacy/index.html?raw';

const gamePrivacyPolicy = privacyPolicy
  .replace(/鸭鸭鸭行动\s*3D/g, '小鸭特攻')
  .replace('</style>', `
    @media (min-width: 760px) {
      main { max-width: none; columns: 2; column-gap: 1.25rem; padding: .65rem 1.1rem; }
      header { column-span: all; display: flex; flex-wrap: wrap; gap: .2rem 1rem; padding-bottom: .5rem; }
      h1 { width: 100%; margin: 0; font-size: 1.6rem; }
      main :is(p, h2) { margin: .2rem 0; line-height: 1.36; }
      section { break-inside: avoid; padding-top: .15rem; }
    }
    </style>`);

function PrivacyPolicyReader() {
  const [page, setPage] = useState(0);
  const [pages] = useState(() => {
    const policy = new DOMParser().parseFromString(gamePrivacyPolicy, 'text/html');
    const sections = Array.from(policy.querySelectorAll('main > section'));
    if (sections.length < 3) return [gamePrivacyPolicy];
    const otherPage = policy.cloneNode(true) as Document;
    for (const section of sections.slice(2)) section.remove();
    Array.from(otherPage.querySelectorAll('main > section')).slice(0, 2).forEach((section) => section.remove());
    return [policy, otherPage].map((doc) => '<!doctype html>' + doc.documentElement.outerHTML);
  });
  return (
    <>
      <iframe title="隐私政策" srcDoc={pages[page]} sandbox="allow-top-navigation-to-custom-protocols"
        className="block h-[min(69dvh,540px)] w-full border-0 bg-[#fafaf7]" />
      <PageControls page={page} pages={pages.length} onPage={setPage} />
    </>
  );
}

const OUTCOME: Record<string, { label: string; cls: string }> = {
  extract: { label: '撤离', cls: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/30' },
  dead: { label: '阵亡', cls: 'bg-red-500/15 text-red-300 ring-red-400/30' },
  mia: { label: '失踪', cls: 'bg-zinc-400/15 text-zinc-300 ring-zinc-400/30' },
};

const DEBUG_PASSWORD = 'DUCKOPS';

function useCountUp(target: number, dur = 1.2, delay = 0) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / (dur * 1000)));
      const e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(target * e));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, dur, delay]);
  return v;
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="pl-key">{children}</kbd>;
}

function LobbyGlyph({ kind }: { kind: 'bag' | 'sound' | 'muted' }) {
  const paths = {
    bag: 'M9 6V4h6v2 M7 6h10l2 5v9H5v-9z M8 13h8v4H8z',
    sound: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
    muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d={paths[kind]} /></svg>;
}

function MuteButton({ muted, onMute }: { muted: boolean; onMute: () => void }) {
  return (
    <button type="button" onClick={onMute} className="lobby-button shrink-0 whitespace-nowrap" aria-label="静音" aria-pressed={muted}>
      <LobbyGlyph kind={muted ? 'muted' : 'sound'} /><span>{muted ? '声音关' : '声音开'}</span>
    </button>
  );
}

function LanguageButton() {
  const locale = useLocale();
  return (
    <button
      type="button"
      onClick={() => setLocale(getLocale() === 'en' ? 'zh' : 'en')}
      className="lobby-button settings-language"
      aria-label={locale === 'en' ? 'Switch language' : '切换语言'}
      title={locale === 'en' ? 'Switch language' : '切换语言'}
      lang={locale === 'en' ? 'zh-CN' : 'en'}
    >
      {locale === 'en' ? '简中' : 'EN'}
    </button>
  );
}

export function ScoreTable({ scores, highlight = -1, compact = false }: { scores: ScoreEntry[]; highlight?: number; compact?: boolean }) {
  if (!scores.length) return <div className="pl-empty">还没有记录<br />完成一次撤离就能登上排行榜！</div>;
  const list = compact ? scores.slice(0, 5) : scores;
  return (
    <ol className="pl-list">
      {list.map((s, i) => (
        <li key={`${s.date}-${i}`} data-highlight={i === highlight || undefined} className={i === highlight ? 'anim-glow' : undefined}>
          <span className="pl-rank">{i + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-num text-[19px] font-bold leading-tight">{fmtMoney(s.score)}</span>
              {(s.mapId || s.characterId) && <span className="block text-xs font-bold opacity-75">
                {s.mapId && getRaidMap(s.mapId).name}{s.mapId && s.characterId && ' · '}{s.characterId && getCharacter(s.characterId).name}
              </span>}
            <span className="block truncate text-[11px] opacity-70">
              {s.best ? <span style={{ color: RARITY_COLORS[s.bestR ?? 0] }}>{s.bestIcon?.startsWith('gear:') ? <GearIcon id={s.bestIcon.slice(5)} className="mr-1 inline-block size-4 align-middle" /> : supplyIcon(s.bestIcon) ? <img className="inline-block size-5 align-middle" src={supplyIcon(s.bestIcon)} alt="" /> : null} {s.best}</span> : '—'}
              <span className="ml-2">{s.kills}杀 · {fmtTime(s.time)}</span>
            </span>
          </span>
          <span className="pl-pill" data-outcome={s.outcome}>{OUTCOME[s.outcome]?.label}</span>
        </li>
      ))}
    </ol>
  );
}

function RarityChips() {
  return (
    <div className="flex flex-wrap gap-1">
      {RARITY_NAMES.map((n, i) => (
        <span key={n} className="pl-chip" style={{ color: RARITY_COLORS[i] }}>{n}</span>
      ))}
    </div>
  );
}

function Help() {
  const rows: [React.ReactNode, string][] = [
    [<><Key>W</Key><Key>A</Key><Key>S</Key><Key>D</Key></>, '移动'],
    [<Key>鼠标</Key>, '瞄准 · 左键射击'],
    [<><Key>空格</Key><Key>右键</Key></>, '翻滚（无敌闪避）'],
    [<><Key>E</Key></>, '搜索容器 / 尸体'],
    [<><Key>R</Key><Key>G</Key><Key>T</Key><Key>H</Key></>, '换弹 · 投掷 · 切雷 · 治疗'],
    [<><Key>Q</Key><Key>1</Key><Key>2</Key></>, '切换武器'],
    [<Key>C</Key>, '轮换背包武器'],
    [<><Key>B</Key><Key>V</Key></>, '背包 · 丢弃最低价值'],
    [<><Key>Esc</Key><Key>M</Key></>, '暂停 · 静音'],
  ];
  return (
    <div className="pl-help">
      <section>
        <h3>键鼠操作</h3>
        <div className="pl-help-rows">
          {rows.map(([k, d], i) => (<div key={i} className="contents"><div className="flex gap-1">{k}</div><div>{d}</div></div>))}
        </div>
      </section>
      <section>
        <h3>触屏操作</h3>
        <p>左半屏拖动移动；右半屏拖动瞄准并<b>自动开火</b>（带吸附、预判和子弹微调）；右下按钮翻滚 / 换弹 / 投掷 / 切雷 / 背包 / 治疗；靠近容器点击「搜索」。点另一把武器的名称切换已装备武器。点「切枪」轮换背包武器。</p>
      </section>
      <section>
        <h3>规则</h3>
        <ul>
          <li>搜刮物资放入背包（默认 20 格，可在仓库强化扩容）。捡到更好的枪械/护甲会立即自动装备；点「背包」可查看物资，点带绿点的枪/甲可直接换装，点其他物品则丢弃，也能一键丢弃最低价值物品。</li>
          <li>进入<b>绿色撤离点</b>停留 6 秒即可撤离。带出的枪械、护甲入库，其余物资折现。</li>
          <li>阵亡或 6 分钟超时：背包物资与出击装备<b>全部丢失</b>。</li>
          <li>鹅老大镇守军事基地，击败它可获得顶级物资。</li>
          <li>驾驶民用车、装甲车或坦克撞击敌人分别造成 20、30、40 点生命伤害，同一目标有短暂冷却。</li>
          <li>民用车可用随身手枪射击。鼠标左键或右摇杆开火，按 R 或点「换弹」装填。其他载具仅使用自身武器。</li>
        </ul>
        <div className="mt-2"><RarityChips /></div>
      </section>
    </div>
  );
}

export function StartScreen({ save, account, kit: sel, mapId, onMap, onWarehouse, onUseWarehouse, onCharacter, onKit, onDeploy, onTraining, onRange, onDebugMode, onAddStash, muted, onMute, onVolume, onShowFps, sfx }: {
  save: SaveData; kit: Loadout; mapId: RaidMapId; onMap: (id: RaidMapId) => void;
  account?: ReactNode;
  onWarehouse: (action: WarehouseAction) => GearItem | undefined; onUseWarehouse: () => void;
  onCharacter: (id: CharacterId) => void; onKit: (k: string) => void;
  onDeploy: (withoutGear: boolean) => void; onTraining: () => void; onRange: () => void; onDebugMode: (enabled: boolean) => void; onAddStash: (amount: number) => void; muted: boolean; onMute: () => void;
  onVolume: (volume: number) => void; onShowFps: (showFps: boolean) => void;
  sfx: Sfx;
}) {
  const [step, setStep] = useState<'home' | 'character' | 'equipment' | 'map'>('home');
  const [direction, setDirection] = useState<'forward' | 'back'>('forward');
  const steps = ['home', 'character', 'equipment', 'map'] as const;
  const goToStep = (next: typeof step) => {
    setDirection(steps.indexOf(next) < steps.indexOf(step) ? 'back' : 'forward');
    setStep(next);
  };
  const [panel, setPanel] = useState<'warehouse' | 'loadout' | 'museum' | 'settings' | 'rank' | 'achievements' | 'help' | 'debug' | 'privacy' | null>(null);
  const [tuning, setTuning] = useState<GearItem>();
  const [debugError, setDebugError] = useState(false);
  const [stashInput, setStashInput] = useState('');
  const [training, setTraining] = useState(false);
  const [withoutGear, setWithoutGear] = useState(false);
  const english = useLocale() === 'en';
  const titleTaps = useRef({ count: 0, lastAt: 0 });
  const stepBody = useRef<HTMLDivElement>(null);
  const openDebug = useCallback(() => { setDebugError(false); setPanel('debug'); }, []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('debug') || window.location.hash === '#debug') openDebug();
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || !event.shiftKey || !(event.ctrlKey || event.metaKey) || event.code !== 'KeyD') return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      event.preventDefault();
      openDebug();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openDebug]);
  useEffect(() => {
    stepBody.current?.scrollTo(0, 0);
    if (step !== 'home') stepBody.current?.focus({ preventScroll: true });
  }, [step]);
  const onTitleTap = () => {
    const now = performance.now(), taps = titleTaps.current;
    if (now - taps.lastAt > 2000) taps.count = 0;
    taps.lastAt = now;
    if (++taps.count === 5) { taps.count = 0; openDebug(); }
  };
  const closePanel = () => setPanel(null);
  const canStartRaid = save.trainingCompleted || save.debugMode;
  const character = getCharacter(save.characterId);
  const gear = availableGear(save.warehouse);
  const hasCustom = hasWarehouseLoadout(gear);
  const equippedWeapon = sel.id === WAREHOUSE_KIT ? gear.weapon : undefined;
  const weaponId = (equippedWeapon && gearDef(equippedWeapon.id)?.weapon) || sel.primary || 'pistol';
  const weapon = WEAPONS[weaponId];
  const tunableWeapon = equippedWeapon ?? save.warehouse.items.find((item) => gearDef(item.id)?.weapon === weaponId);
  const trait = weaponTrait(weaponId);
  const passive = weaponPassiveLabel(weaponId);
  const previewWeapon = equippedWeapon ? gunWithMods(weaponId, gearMods(equippedWeapon)) ?? weapon : weapon;
  // 拖动预算时武器会快速切换：3D 预览延迟 180ms 再换模，避免连续重建几何体导致掉帧/黑屏。
  const [previewWeaponId, setPreviewWeaponId] = useState(weaponId);
  useEffect(() => {
    if (previewWeaponId === weaponId) return;
    const timer = window.setTimeout(() => setPreviewWeaponId(weaponId), 180);
    return () => window.clearTimeout(timer);
  }, [weaponId, previewWeaponId]);
  const startPreparation = (isTraining: boolean) => {
    setTraining(isTraining);
    setWithoutGear(false);
    goToStep('character');
  };
  const [kitStyle, setKitStyle] = useState(() => KIT_STYLES.find((style) => sel.id.startsWith(`budget-${style.id}-`))?.id ?? 'balanced');
  const [budget, setBudget] = useState(() => Math.max(35000, sel.cost));
  const sliderMax = Math.min(Math.floor(save.stash / 500) * 500, budgetLoadout(kitStyle, Infinity).cost);
  const shownBudget = Math.min(sliderMax, budget);
  const doctrines = [...KIT_STYLES].sort((a,b) => budgetLoadout(a.id,Infinity).cost - budgetLoadout(b.id,Infinity).cost);
  const doctrine = doctrines.find((style) => style.id === kitStyle) ?? doctrines[1];
  const chooseBudget = (style: string, amount: number) => {
    setKitStyle(style);
    setBudget(amount);
    const nextKit = budgetLoadout(style, Math.min(save.stash, amount));
    if (nextKit.id !== sel.id) onKit(nextKit.id);
  };
  const supplies = [
    { key: 'bandages', name: '绷带', count: sel.bandages },
    { key: 'medkits', name: '急救针', count: sel.medkits },
    ...THROWABLE_IDS.map((id) => ({ key: id, name: THROWABLES[id].name, count: sel.throwables[id] ?? 0 })),
  ];
  const stepTitle = { character: '选择角色', equipment: '选择装备', map: '选择战区' } as const;

  const weaponStats = (
    <dl className="kit-stats">
      <div><dt>单发伤害</dt><dd>{weapon.lootAmmo ? `≤${LOOT_DAMAGE_CAP}` : Math.round(previewWeapon.dmg * characterWeaponBonus(character, weaponId).damage)}</dd></div>
      <div><dt>射速</dt><dd>{Math.round(previewWeapon.rate * 60)} <small>RPM</small></dd></div>
      <div><dt>护甲</dt><dd>{characterArmor(character, sel.armor)}</dd></div>
    </dl>
  );

  return (
    <main className="lobby tactical-lobby" data-stage={step} onClickCapture={tacticalClick}>
      <div className="lobby-layout">
        <header className="lobby-header">
          {step === 'home' && <h1 onClick={onTitleTap} className="title-font lobby-wordmark">小鸭特攻</h1>}
          <nav className="lobby-tools" aria-label="大厅功能">
            {step !== 'home' && !training && (
              <ol className="stepper" aria-label="出击准备">
                <li className="stepper-glider" aria-hidden="true" style={{ translate: `${(steps.indexOf(step) - 1) * 100}% 0` }} />
                {(['character', 'equipment', 'map'] as const).map((stage, i) => (
                  <li key={stage}><button type="button" aria-label={stepTitle[stage]} aria-current={step === stage ? 'step' : undefined} onClick={() => goToStep(stage)}>
                    {i + 1} <span>{['角色', '装备', '战区'][i]}</span>
                  </button></li>
                ))}
              </ol>
            )}
            <button type="button" className="lobby-button" aria-haspopup="dialog" onClick={() => setPanel('warehouse')}><LobbyGlyph kind="bag" />背包</button>
            <button type="button" className="lobby-button lobby-settings-trigger" aria-label="设置" title="设置"
              aria-haspopup="dialog" onClick={() => setPanel('settings')}>
              <img src={settingsGear} alt="" width={26} height={26} draggable={false} />
            </button>
          </nav>
        </header>

        {step === 'home' ? (
          <div className="lobby-home scroll-y">
            {!panel && account}
            <div className="lobby-home-actions">
              <button type="button" className="lobby-button lobby-primary" onClick={() => startPreparation(!canStartRaid)}>
                {canStartRaid ? '准备出击' : '新手行动'}
              </button>
              <button type="button" className="lobby-button" onClick={() => startPreparation(canStartRaid)}>
                {canStartRaid ? (save.trainingCompleted ? '重玩新手行动' : '新手行动') : '正式行动'}
              </button>
              <button type="button" className="lobby-button" onClick={onRange}>靶场</button>
              <button type="button" className="lobby-button" aria-haspopup="dialog" onClick={() => setPanel('achievements')}>{english ? 'Achievements' : '成就'}</button>
              <button type="button" className="lobby-button" aria-haspopup="dialog" onClick={() => setPanel('museum')}>武器博物馆</button>
            </div>
          </div>
        ) : (
          <section className="lobby-preparation" aria-label={stepTitle[step]}>
            <div key={step} ref={stepBody} tabIndex={-1} className="lobby-step-body step-view scroll-y" data-direction={direction}>
              {step === 'character' && <OperatorCarousel character={character} onSelect={onCharacter} />}

              {step === 'equipment' && (
                <div className="kit-console">
                  <section className="kit-preview" aria-label="武器预览与预算">
                    <FlipCard mode="fade" className="kit-inspection" frontLabel="翻回武器预览" backLabel="查看武器属性"
                      front={(visible) => <>
                        <header className="pl-flip-heading">
                          <h3 title={weapon.name}>{weapon.name}</h3>
                          <p className="kit-specialty">{weaponCategory(weaponId)}</p>
                        </header>
                        <div className="kit-weapon-stage">
                          <img className="kit-weapon-fallback" alt="" src={weaponIconDataUrl(weapon.id)} draggable={false} />
                          <GunPreview3D weaponId={previewWeaponId} mods={previewWeaponId === weaponId && equippedWeapon ? gearMods(equippedWeapon) : undefined} className="kit-weapon-3d" visible={visible} />
                        </div>
                        {weaponStats}
                      </>}
                      back={<>
                        <header className="pl-flip-heading">
                          <h3 title={weapon.name}>{weapon.name}</h3>
                          <p className="kit-specialty">{weaponCategory(weaponId)}</p>
                        </header>
                        {weaponStats}
                        <div className="kit-traits">
                          <header>
                            <strong>武器特性</strong>
                            <button type="button" className="lobby-button" aria-haspopup="dialog"
                              onClick={() => tunableWeapon ? setTuning(tunableWeapon) : setPanel('loadout')}>
                              {tunableWeapon ? '武器改装' : '打开军械库'}
                            </button>
                          </header>
                          <p>{trait}{passive && passive !== trait ? ' · ' + passive : ''}</p>
                          <p>{character.specialty.categories.includes(weaponCategory(weaponId)) ? character.specialty.description : character.trait.description}</p>
                        </div>
                      </>} />
                    <div className="kit-budget-card glass-panel">
                      <BudgetCrown amount={shownBudget} max={sliderMax} balance={save.stash}
                        onDetent={() => { if (!muted) { sfx.unlock(); sfx.play('tick', undefined, undefined, .4); } }}
                        onChange={(amount) => chooseBudget(kitStyle, amount)} />
                    </div>
                  </section>
                  <KitOptionsScroll>
                    <div className="kit-styles glass-panel" role="group" aria-label="配装风格">
                      {doctrines.map((style) => (
                        <button key={style.id} type="button" className="lobby-button kit-style-choice"
                          aria-pressed={sel.id !== WAREHOUSE_KIT && style.id === doctrine.id} title={style.note}
                          onClick={() => chooseBudget(style.id, shownBudget)}>
                          <DoctrinePack level={style.pack} /><span>{style.name}</span>
                        </button>
                      ))}
                    </div>
                    <section className="doctrine-intel glass-panel" aria-label="配装详情">
                      <header className="kit-doctrine-heading">
                        <h3>{sel.id === WAREHOUSE_KIT ? sel.name : doctrine.name}</h3>
                        {sel.id !== WAREHOUSE_KIT && <p>{doctrine.note}</p>}
                      </header>
                      <dl className="kit-doctrine-rows">
                        <div><dt>主武器</dt><dd>{weapon.name}</dd></div>
                        <div><dt>护甲</dt><dd>{sel.armor ? characterArmor(character, sel.armor) : '无护甲'}</dd></div>
                        <div className="kit-doctrine-supplies"><dt>携带补给</dt><dd>{supplies.filter(({ count }) => count > 0).map(({ name, count }) => `${name}×${count}`).join(' · ') || '无补给'}</dd></div>
                      </dl>
                    </section>
                    <div className="kit-custom glass-panel">
                      <div className="kit-price-row">
                        <label className="pl-switch kit-empty-toggle">
                          <input type="checkbox" role="switch" checked={withoutGear}
                            onChange={(event) => setWithoutGear(event.currentTarget.checked)} />
                          <span>零装备出击</span>
                        </label>
                      </div>
                      <div className="lobby-custom">
                        <button type="button" className="lobby-button" aria-haspopup="dialog" onClick={() => setPanel('loadout')}>自定义配装</button>
                        {hasCustom && (
                          <button type="button" className="lobby-button" aria-pressed={sel.id === WAREHOUSE_KIT} onClick={onUseWarehouse}>
                            {sel.id === WAREHOUSE_KIT ? '已选自定义配装' : '使用自定义配装'}
                          </button>
                        )}
                      </div>
                    </div>
                  </KitOptionsScroll>
                </div>
              )}

              {step === 'map' && (
                <LevelPicker selected={mapId} extracts={save.extracts} debugMode={save.debugMode} onPick={onMap} />
              )}
            </div>
            <footer className="lobby-step-actions">
              <button type="button" className="lobby-button" onClick={() => goToStep(step === 'map' ? 'equipment' : step === 'equipment' ? 'character' : 'home')}>返回</button>
              <button type="button" className="lobby-button lobby-primary" data-deploy={step === 'map' || (step === 'character' && training) || undefined} onClick={
                step === 'map' ? () => onDeploy(withoutGear)
                  : step === 'equipment' ? () => goToStep('map')
                    : training ? onTraining : () => goToStep('equipment')
              }>
                {step === 'map' ? '开始行动' : step === 'equipment' ? '下一步：选择战区' : training ? '进入新手行动' : '下一步：选择装备'}
              </button>
            </footer>
          </section>
        )}
      </div>
      {(panel === 'warehouse' || panel === 'loadout') && (
        <Armory key={panel} mode={panel === 'loadout' ? 'loadout' : 'inventory'} save={save} onAction={onWarehouse} onClose={closePanel} />
      )}
      {tuning && <WeaponTuning gear={tuning} save={save} onEdit={onWarehouse} onClose={() => setTuning(undefined)} />}
      {panel === 'museum' && <WeaponMuseum save={save} onClose={closePanel} onEdit={onWarehouse} sfx={sfx} />}
      {panel === 'achievements' && <AchievementPanel unlocks={save.achievements} onClose={closePanel} />}
      {panel === 'settings' && (
        <LobbyDialog title="设置" onClose={closePanel}>
          <div className="lobby-settings">
            <div className="settings-controls glass-panel">
              <div className="settings-volume">
                <label htmlFor="master-volume">总音量</label>
                <output htmlFor="master-volume">{save.volume}%</output>
                <input id="master-volume" type="range" min={0} max={100} value={save.volume}
                  aria-valuetext={save.volume + '%'}
                  style={{ '--pl-volume': save.volume + '%' } as React.CSSProperties}
                  onChange={(event) => onVolume(event.currentTarget.valueAsNumber)} />
              </div>
              <div className="settings-switches">
                <label className="pl-switch">
                  <input type="checkbox" role="switch" checked={muted} onChange={onMute} />
                  <span>静音</span>
                </label>
                <label className="pl-switch">
                  <input type="checkbox" role="switch" checked={save.showFps}
                    onChange={(event) => onShowFps(event.currentTarget.checked)} />
                  <span>显示 FPS</span>
                </label>
              </div>
            </div>
            <div className="settings-links glass-panel">
              <div className="lobby-setting"><span>语言</span><LanguageButton /></div>
              <button type="button" className="lobby-button" onClick={() => setPanel('help')}>操作与规则</button>
              <button type="button" className="lobby-button" onClick={() => setPanel('rank')}>本地排行榜</button>
              <button type="button" className="lobby-button" onClick={() => setPanel('privacy')}>隐私政策</button>
            </div>
          </div>
        </LobbyDialog>
      )}
      {panel === 'privacy' && (
        <LobbyDialog title="隐私政策" onClose={() => setPanel('settings')}>
          <PrivacyPolicyReader />
        </LobbyDialog>
      )}
      {panel === 'debug' && (
        <LobbyDialog title="调试模式" onClose={() => setPanel(null)}>
          {save.debugMode ? (
            <div className="pl-form">
              <p className="pl-title pl-title-good" style={{ fontSize: '1.35rem' }}>调试模式已开启</p>
              <p className="pl-sub" style={{ margin: 0 }}>全部正式战区可以进入。调试状态保存在本机。</p>
              <div className="pl-stats" style={{ marginTop: 0 }}>
                <div className="pl-stat"><small>账户余额</small><b>¥{fmtMoney(save.stash)}</b></div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[100000, 1000000, 10000000].map((amount) => (
                  <button key={amount} type="button" className="lobby-button"
                    onClick={() => { onAddStash(amount); sfx.play('ui'); }}>
                    +{amount >= 10000000 ? '1000万' : amount >= 1000000 ? '100万' : '10万'}
                  </button>
                ))}
              </div>
              <form className="flex gap-2" onSubmit={(event) => {
                event.preventDefault();
                const amount = Number.parseInt(stashInput.trim(), 10);
                if (!Number.isFinite(amount) || amount <= 0) return;
                onAddStash(Math.min(amount, 999_999_999));
                sfx.play('ui');
                setStashInput('');
              }}>
                <input
                  value={stashInput}
                  onChange={(event) => setStashInput(event.target.value.replace(/[^\d]/g, ''))}
                  inputMode="numeric"
                  maxLength={9}
                  placeholder="自定义金额"
                  aria-label="自定义金额"
                  className="pl-field"
                />
                <button type="submit" className="lobby-button lobby-primary shrink-0">增加</button>
                <button type="button" onClick={() => { onAddStash(-save.stash); sfx.play('ui'); }}
                  className="lobby-button pl-btn-danger shrink-0">清零</button>
              </form>
              <p className="pl-note" style={{ margin: 0 }}>仅调整余额，不影响战绩与库存。</p>
              <button type="button" onClick={() => { onDebugMode(false); setPanel(null); }} className="lobby-button">关闭调试模式</button>
            </div>
          ) : (
            <form className="pl-form" onSubmit={(event) => {
              event.preventDefault();
              const password = new FormData(event.currentTarget).get('password');
              if (typeof password !== 'string' || password.trim().normalize('NFKC').toUpperCase() !== DEBUG_PASSWORD) {
                setDebugError(true);
                return;
              }
              setDebugError(false);
              onDebugMode(true);
            }}>
              <label htmlFor="debug-password">输入调试密码</label>
              <input id="debug-password" name="password" type="password" autoComplete="off" maxLength={64} onChange={() => setDebugError(false)} className="pl-field" />
              {debugError && <p role="alert" className="pl-sub" style={{ margin: 0, color: 'var(--pl-red-dark)' }}>密码不正确，请重试。</p>}
              <button type="submit" className="lobby-button lobby-primary">进入调试模式</button>
            </form>
          )}
        </LobbyDialog>
      )}
      {(panel === 'rank' || panel === 'help') && (
        <LobbyDialog title={panel === 'rank' ? '本地排行榜' : '操作与规则'} onClose={() => setPanel('settings')}>
          {panel === 'rank' ? <ScoreTable scores={save.scores} /> : <Help />}
        </LobbyDialog>
      )}
    </main>
  );
}

export function PauseMenu({ training, range, stats, onResume, onRestart, onQuit, muted, onMute }: {
  training: boolean; range: boolean; stats: { time: number; value: number; kills: number; items: number }; onResume: () => void; onRestart: () => void; onQuit: () => void; muted: boolean; onMute: () => void;
}) {
  const [confirm, setConfirm] = useState<'restart' | 'quit' | null>(null);
  const closeConfirm = () => setConfirm(null);
  const requestRestart = () => range || training ? onRestart() : setConfirm('restart');
  const requestQuit = () => range || training ? onQuit() : setConfirm('quit');
  return (
    <div className="pl-overlay scroll-y" onClickCapture={tacticalClick}>
      <section className="pl-board anim-pop" role="dialog" aria-label="行动暂停">
        <div className="flex items-center justify-between gap-3">
          <h2 className="pl-title">行动暂停</h2>
          <MuteButton muted={muted} onMute={onMute} />
        </div>
        <div className="pl-stats">
          {[['剩余时间', range ? '不限时' : fmtTime(stats.time)], ['背包价值', `¥${fmtMoney(stats.value)}`], ['击杀', `${stats.kills}`]].map(([k, v]) => (
            <div key={k} className="pl-stat"><small>{k}</small><b>{v}</b></div>
          ))}
        </div>
        <div className="pl-actions pl-actions-col">
          <button type="button" onClick={onResume} className="lobby-button lobby-primary">继续行动 <Key>Esc</Key></button>
          <button type="button" onClick={requestRestart} className="lobby-button">{range ? '重置靶场' : training ? '重开训练' : '重新部署'}</button>
          <button type="button" onClick={requestQuit} className="lobby-button pl-btn-danger">放弃行动 · 返回大厅</button>
        </div>
        <p className="pl-note">{range ? '靶场练习免费，可以随时重置' : training ? '新手行动免费，可以随时重开' : '放弃或重新部署将损失本局背包物资与出击装备'}</p>
      </section>
      {confirm && (
        <LobbyDialog title={confirm === 'restart' ? '重新部署' : '放弃行动'} onClose={closeConfirm}>
          <div className="pl-pause-confirm">
            <p>{confirm === 'restart' ? '重新部署会放弃本局，并扣除下一局的装备费（如有）。确定重开？'
              : '返回大厅会放弃本局物资和出击装备。确定放弃？'}</p>
            <div className="pl-actions">
              <button type="button" className="lobby-button" onClick={closeConfirm}>取消</button>
              <button type="button" className="lobby-button pl-btn-danger" onClick={confirm === 'restart' ? onRestart : onQuit}>
                {confirm === 'restart' ? '确认重新部署' : '确认放弃'}
              </button>
            </div>
          </div>
        </LobbyDialog>
      )}
    </div>
  );
}

export interface GameOverData { r: RaidResult; rank: number; stashBefore: number; stashAfter: number; newAchievements?: AchievementId[] }

function ResultActions({ primary, onPrimary, onMenu }: { primary: ReactNode; onPrimary: () => void; onMenu: () => void }) {
  return (
    <div className="pl-actions">
      <button type="button" onClick={onPrimary} className="lobby-button lobby-primary">{primary} <Key>Enter</Key></button>
      <button type="button" onClick={onMenu} className="lobby-button">返回大厅 <Key>Esc</Key></button>
    </div>
  );
}

export function GameOverScreen({ data, scores, onRetry, onMenu, canRetryKit }: {
  data: GameOverData; scores: ScoreEntry[]; onRetry: () => void; onMenu: () => void; canRetryKit: boolean;
}) {
  const { r, rank } = data;
  const [showScores, setShowScores] = useState(false);
  const [lootPage, setLootPage] = useState(0);
  const lootPageSize = 10;
  const english = useLocale() === 'en';
  const ok = r.outcome === 'extract';
  const score = useCountUp(r.score, 1.3, 0.35);
  const value = useCountUp(r.value, 1.0, 0.2);
  if (r.mode === 'range') {
    return (
      <div onClickCapture={tacticalClick} className="pl-overlay scroll-y">
        <section className="pl-board anim-pop">
          <span className="pl-tag">RANGE</span>
          <h2 className="pl-title">靶场练习结束</h2>
          <p className="pl-sub">练习 {fmtTime(r.time)} · 击杀 {r.kills} · 未计入战绩</p>
          <ResultActions primary="重新进入靶场" onPrimary={onRetry} onMenu={onMenu} />
        </section>
      </div>
    );
  }
  if (r.training) {
    const reward = data.stashAfter - data.stashBefore;
    return (
      <div onClickCapture={tacticalClick} className="pl-overlay scroll-y">
        <section className="pl-board anim-pop">
          <span className="pl-tag">TRAINING</span>
          <h2 className={cn('pl-title', ok && 'pl-title-good')}>{ok ? '新手行动完成' : '新手行动结束'}</h2>
          <p className="pl-sub">
            {ok ? (reward ? `成功带回${r.best?.name}，仓库增加 ¥${fmtMoney(reward)}。` : '成功带回训练物资。首通奖励已领取。') : (r.outcome === 'mia' ? '训练时间结束，可以免费再试一次。' : '可以免费再试一次。')}
          </p>
          <ResultActions primary={ok ? `开始正式行动${canRetryKit ? '' : '（跑刀）'}` : '再练一次'} onPrimary={onRetry} onMenu={onMenu} />
        </section>
      </div>
    );
  }
  if (showScores) {
    return (
      <div className="pl-overlay scroll-y" onClickCapture={tacticalClick}>
        <section className="pl-board pl-board-wide pl-result-scores anim-pop">
          <h2 className="pl-title">本地排行榜</h2>
          <ScoreTable scores={scores} highlight={rank} compact />
          <div className="pl-actions">
            <button type="button" className="lobby-button" onClick={() => setShowScores(false)}>{english ? 'Back to Results' : '返回结算'}</button>
          </div>
        </section>
      </div>
    );
  }
  const title = ok ? '撤离成功' : r.outcome === 'dead' ? '行动失败 · 阵亡' : '行动失败 · 失踪';
  const kitName = r.startedWithoutGear ? (english ? 'No gear' : '零装备') : r.kit === WAREHOUSE_KIT ? '仓库配装' : findLoadout(r.kit)?.name ?? '跑刀';
  const counts = [0, 0, 0, 0, 0, 0];
  for (const it of r.items) counts[it.rarity]++;
  return (
    <div onClickCapture={tacticalClick} className="pl-overlay scroll-y">
      <div className="w-full max-w-4xl">
        <section className="pl-board pl-board-wide pl-result-board anim-pop">
          <div className="pl-result-summary">
            <div className="pl-result-heading flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="pl-tag">{ok ? 'EXTRACTED' : r.outcome === 'dead' ? 'KILLED IN ACTION' : 'MISSING IN ACTION'}</span>
                <h2 className={cn('pl-title', ok ? 'pl-title-good' : 'pl-title-bad')}>{title}</h2>
                <p className="pl-sub">{`${getRaidMap(r.mapId).name} · ${getCharacter(r.characterId).name} · 存活 ${fmtTime(r.time)} · 击杀 ${r.kills} · 装备「${kitName}」${ok ? '已带回' : r.kitCost || r.usedGear.length ? '已丢失' : ''}`}</p>
              </div>
              <div className="pl-score">
                <small>本局得分</small>
                <b>{fmtMoney(score)}</b>
                {rank === 0 && r.score > 0 ? <span className="pl-badge anim-glow">★ 新纪录！</span>
                  : rank > 0 ? <span className="pl-badge">排行榜第 {rank + 1} 名</span> : null}
              </div>
            </div>

            <NewAchievements ids={data.newAchievements} />

            <div className="pl-stats">
              <div className={cn('pl-stat', ok && 'pl-stat-good')}><small>带出物资</small><b>{ok ? `¥${fmtMoney(value)}` : '¥0'}</b></div>
              <div className="pl-stat"><small>战斗得分</small><b>{`+${fmtMoney(ok ? r.killScore : Math.floor(r.killScore * 0.3))}`}</b></div>
              <div className={cn('pl-stat', !ok && 'pl-stat-bad')}><small>损失物资</small><b>{ok ? '¥0' : `¥${fmtMoney(r.value)}`}</b></div>
              <div className="pl-stat pl-stat-good"><small>仓库余额</small><b>{`¥${fmtMoney(data.stashAfter)}`}</b></div>
            </div>

          </div>

          <div className="pl-result-inventory">
            {ok && !!r.foundGear.length && <p className="pl-sub" style={{ color: 'var(--pl-green-dark)' }}>{r.foundGear.length} 件枪械或护甲已入库 · 其余物资折现 ¥{fmtMoney(r.cashValue)}</p>}
            <div className="mb-2 mt-3 flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="tracking-widest">{ok ? '带出物资' : '丢失物资'} · {r.items.length} 件</span>
              {counts.map((n, i) => n > 0 && i >= 2 ? <span key={i} className="pl-chip" style={{ color: RARITY_COLORS[i] }}>{RARITY_NAMES[i]}×{n}</span> : null)}
            </div>
            {r.items.length ? (
              <div className="pl-loot">
                {r.items.slice(lootPage * lootPageSize, (lootPage + 1) * lootPageSize).map((it, i) => (
                  <div key={i} className="pl-loot-item anim-pop" data-lost={!ok || undefined} style={{ animationDelay: `${300 + i * 45}ms`, borderColor: RARITY_COLORS[it.rarity] }}>
                    {supplyIcon(it.icon) ? <img className="size-12" src={supplyIcon(it.icon)} alt="" /> : it.icon.startsWith('gear:') ? <GearIcon id={it.icon.slice(5)} className="size-12" /> : <span className="text-2xl leading-none">{it.icon === 'GUN' ? '🔫' : it.icon}</span>}
                    <span>{it.name}</span>
                    <b>{it.value >= 10000 ? `${(it.value / 10000).toFixed(1)}万` : fmtMoney(it.value)}</b>
                  </div>
                ))}
              </div>
            ) : <div className="pl-empty">背包空空如也</div>}
            <PageControls page={lootPage} pages={Math.ceil(r.items.length / lootPageSize)} onPage={setLootPage} />
          </div>

          <div className="pl-actions">
            <button type="button" onClick={onRetry} className="lobby-button lobby-primary">
              {`再次部署${!canRetryKit ? '（跑刀）' : ''}`} <span className="flex gap-1"><Key>Enter</Key><Key>R</Key></span>
            </button>
            <button type="button" onClick={onMenu} className="lobby-button">返回大厅 <Key>Esc</Key></button>
            <button type="button" className="lobby-button" onClick={() => setShowScores(true)}>本地排行榜</button>
          </div>
        </section>
      </div>
    </div>
  );
}
