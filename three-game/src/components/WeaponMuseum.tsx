import { useEffect, useRef, useState } from 'react';
import type { Sfx } from '../game/audio';
import { fmtMoney, RARITY_COLORS, RARITY_NAMES, WEAPONS, weaponCategory } from '../game/data';
import { gearDef, gearLabel, gearMods, modSlots, modWeapon, modsKey, sameGear, TUNE_DESCS, TUNE_LABELS, tuningPrice, tunesForWeapon, type GearItem, type WeaponTuneAction } from '../game/warehouse';
import { weaponIconDataUrl } from '../game/gear-icons';
import { GUN_MOD_PARTS } from '../game/gun-models';
import type { SaveData } from '../game/storage';
import { WeaponStats } from './Armory';
import GunPreview3D from './GunPreview3D';
import GearIcon from './GearIcon';
import LobbyDialog from './LobbyDialog';
import MuseumTrial from './MuseumTrial';
import SelectionReel from './SelectionReel';

export default function WeaponMuseum({ save, onEdit, onClose, sfx }: {
  save: SaveData;
  onEdit: (action: WeaponTuneAction) => GearItem | undefined;
  onClose: () => void;
  sfx: Sfx;
}) {
  const { items, selected } = save.warehouse;
  const [focus, setFocus] = useState(selected.weapon);
  const [view, setView] = useState<'detail' | 'trial'>('detail');
  const [tab, setTab] = useState<'overview' | 'tuning'>('overview');
  const backFocus = useRef<HTMLButtonElement>(null);
  const trialEntry = useRef<HTMLButtonElement>(null);
  const lastView = useRef(view);
  const guns = items.filter((item) => gearDef(item.id)?.kind === 'weapon');
  const active = guns.find((item) => sameGear(focus, item)) ?? guns[0];
  const item = active && gearDef(active.id);
  const base = item?.weapon ? WEAPONS[item.weapon] : undefined;
  const mods = gearMods(active);
  const slots = active ? modSlots(active.id) : 0;
  const price = item ? tuningPrice(item) : 0;
  const edit = (action: WeaponTuneAction) => {
    const result = onEdit(action);
    if (result) setFocus(result);
  };
  const back = () => {
    if (view === 'trial') setView('detail');
    else onClose();
  };
  useEffect(() => {
    if (view === lastView.current) return;
    if (view === 'detail' && lastView.current === 'trial') trialEntry.current?.focus();
    else backFocus.current?.focus();
    lastView.current = view;
  }, [view]);

  return (
    <LobbyDialog title="武器博物馆" variant="museum" onClose={onClose} onCancel={back}
      accessory={<>
        {<button ref={backFocus} type="button" className="lobby-button museum-back" onClick={back}>
          {view === 'trial' ? '返回展品' : '返回'}
        </button>}
        <span className="museum-balance">余额 <strong>¥{fmtMoney(save.stash)}</strong></span>
      </>}>
      {view === 'trial' && base ? (
        <MuseumTrial base={base} mods={mods} sfx={sfx} />
      ) : view === 'detail' && active && item && base ? (
        <div className="museum-browser">
          <SelectionReel label="已收藏武器" activeIndex={guns.indexOf(active)}
            onPick={(index) => setFocus(guns[index])}
            items={guns.map((gear) => {
              const def = gearDef(gear.id)!;
              return { id: `${gear.id}|${modsKey(gearMods(gear))}`, content: <>
                <img src={weaponIconDataUrl(def.weapon!)} alt="" />
                <span><strong>{def.name}</strong><small>{RARITY_NAMES[def.rarity]} · ×{gear.count}{sameGear(selected.weapon, gear) && ' · 已配装'}</small>
                {gearLabel(gear) && <small>{gearLabel(gear)}</small>}</span>
              </> };
            })} />
          <div className="museum-tabs" role="tablist" aria-label="武器展品">
            {(['overview', 'tuning'] as const).map((id) => (
              <button key={id} id={'museum-tab-' + id} type="button" className="lobby-button"
                role="tab" aria-selected={tab === id} aria-controls="museum-tab-panel" tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(event) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  const next = event.key === 'Home' ? 'overview' : event.key === 'End' ? 'tuning'
                    : id === 'overview' ? 'tuning' : 'overview';
                  setTab(next);
                  document.getElementById('museum-tab-' + next)?.focus();
                }}>
                {id === 'overview' ? '概览' : '改装'}
              </button>
            ))}
          </div>
          <div className="museum-layout museum-tab-layout" id="museum-tab-panel" role="tabpanel" aria-labelledby={'museum-tab-' + tab}>
            {tab === 'overview' ? (
              <section className="museum-exhibit" aria-label="展品预览">
                <header>
                  <h3>{base.name}</h3>
                  <p style={{ color: RARITY_COLORS[base.rarity] }}>{RARITY_NAMES[base.rarity]} · {weaponCategory(base.id)}{sameGear(selected.weapon, active) && ' · 已配装'}</p>
                </header>
                <div className="museum-stage">
                  <GunPreview3D weaponId={base.id} mods={mods} className="museum-gun" wideFraming />
                  <GearIcon id={base.id} label={base.name} className="exhibit-badge" />
                  <button ref={trialEntry} className="museum-trial-entry" type="button" onClick={() => setView('trial')}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                      <circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
                    </svg>
                    试射
                  </button>
                </div>
                <WeaponStats base={base} tuned={modWeapon(base, mods)} />
              </section>
            ) : (
              <section className="museum-tuning" aria-label="改装台">
                <header>
                  <div className="museum-tune-heading">
                    <h3>改装台</h3>
                    <button className="museum-reset" type="button" disabled={!mods.length}
                      onClick={() => edit({ type: 'resetTunes', gear: active })}>一键重置</button>
                  </div>
                  <p aria-live="polite">槽位 {mods.length}/{slots} · 单次 ¥{fmtMoney(price)}</p>
                  <p>卸下或重置不退款，重新安装需付费。</p>
                </header>
                <div className="museum-tune-list scroll-y">
                  {save.stash < price && mods.length < slots && <p className="museum-funds">余额不足</p>}
                  {tunesForWeapon(active.id).map((mod) => {
                    const installed = mods.includes(mod);
                    return (
                      <div className="museum-tune-option" key={mod}>
                    <button type="button" className="museum-tune"
                      disabled={!installed && (mods.length >= slots || save.stash < price)}
                      aria-label={installed ? '卸下' + TUNE_LABELS[mod] : '安装' + TUNE_LABELS[mod]}
                      aria-describedby={'museum-mod-' + mod}
                      onClick={() => edit({ type: installed ? 'untune' : 'tune', gear: active, mod })}>
                      <strong>{TUNE_LABELS[mod]}</strong>
                      <span className="museum-tune-state">{installed ? '卸下' : mods.length >= slots ? '槽位已满' : '安装'}</span>
                    </button>
                    <p id={'museum-mod-' + mod} className="museum-tune-note">
                      {TUNE_DESCS[mod]}{GUN_MOD_PARTS[mod] && <span className="museum-part"> · 外观 · {GUN_MOD_PARTS[mod]}</span>}
                    </p>
                  </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      ) : (
        <div className="museum-empty">
          <h3>展柜还是空的</h3>
          <p>从行动中带回一把武器，或在背包的商店购买，武器就会出现在这里。</p>
        </div>
      )}
    </LobbyDialog>
  );
}
