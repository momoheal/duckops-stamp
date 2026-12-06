import { useState } from 'react';
import { fmtMoney, RARITY_NAMES, WEAPONS, weaponCategory, weaponPassiveLabel, weaponTrait } from '../game/data';
import type { SaveData } from '../game/storage';
import {
  gearDef, gearMods, modSlots, modWeapon, sameGear, TUNE_DESCS, TUNE_LABELS, tuningPrice, tunesForWeapon,
  weaponCombo, type GearItem, type WeaponTuneAction,
} from '../game/warehouse';
import GearIcon from './GearIcon';
import GunPreview3D from './GunPreview3D';
import LobbyDialog from './LobbyDialog';
import WeaponStats from './WeaponStats';

export default function WeaponTuning({ gear, save, onEdit, onClose }: {
  gear: GearItem;
  save: SaveData;
  onEdit: (action: WeaponTuneAction) => GearItem | undefined;
  onClose: () => void;
}) {
  const [focus, setFocus] = useState(gear);
  const active = save.warehouse.items.find((item) => sameGear(focus, item));
  const item = active && gearDef(active.id);
  const base = item?.weapon ? WEAPONS[item.weapon] : undefined;
  const mods = gearMods(active);
  const slots = active ? modSlots(active.id) : 0;
  const combo = weaponCombo(mods);
  const edit = (action: WeaponTuneAction) => {
    const updated = onEdit(action);
    if (updated) setFocus(updated);
  };

  return (
    <LobbyDialog variant="tuning" title="武器改装" onClose={onClose}>
      {active && item && base ? (
        <div className="weapon-tuning">
          <section className="weapon-tuning-preview glass-panel" aria-label="武器预览">
            <header>
              <h3>{base.name}</h3>
              <p>{RARITY_NAMES[base.rarity]} · {weaponCategory(base.id)}</p>
            </header>
            <div className="weapon-tuning-stage">
              <GearIcon id={active.id} className="weapon-tuning-fallback" />
              <GunPreview3D weaponId={base.id} mods={mods} className="weapon-tuning-gun museum-gun" />
            </div>
            <WeaponStats base={base} tuned={modWeapon(base, mods)} />
            <p className="weapon-tuning-trait">{[weaponTrait(base.id), weaponPassiveLabel(base.id)].filter((text, i, list) => text && list.indexOf(text) === i).join(' · ')}</p>
            {combo && <p className="weapon-tuning-trait">{combo.name} · {combo.desc}</p>}
          </section>
          <section className="weapon-tuning-options" aria-label="改装列表">
            <header className="weapon-tuning-summary">
              <div>
                <strong aria-live="polite">槽位 {mods.length}/{slots} · 余额 ¥{fmtMoney(save.stash)}</strong>
                <p>卸下或重置不退款，重新安装需付费。</p>
              </div>
              <button className="lobby-button" type="button" disabled={!mods.length}
                onClick={() => edit({ type: 'resetTunes', gear: active })}>一键重置</button>
            </header>
            <ul className="weapon-tuning-grid">
              {tunesForWeapon(active.id).map((mod) => {
                const installed = mods.includes(mod);
                const price = tuningPrice(item, mod);
                const full = mods.length >= slots;
                const canAfford = save.stash >= price;
                return (
                  <li key={mod} className="weapon-tuning-mod" data-mod={mod} data-installed={installed}>
                    <strong>{TUNE_LABELS[mod]}</strong>
                    <p>{TUNE_DESCS[mod]}</p>
                    <button type="button" className="lobby-button" disabled={!installed && (full || !canAfford)}
                      aria-label={installed ? '卸下' + TUNE_LABELS[mod] : '安装' + TUNE_LABELS[mod]}
                      onClick={() => edit({ type: installed ? 'untune' : 'tune', gear: active, mod })}>
                      <span>{installed ? '已装 · 卸下' : full ? '槽位已满' : canAfford ? '安装' : '余额不足'}</span>
                      <span className="font-num">¥{fmtMoney(price)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : <p className="armory-empty">背包没有这把武器。</p>}
    </LobbyDialog>
  );
}
