import { LOOT_DAMAGE_CAP, type WeaponDef } from '../game/data';
import { cn } from '../utils/cn';

/** Compact stat grid; values changed by a mod are highlighted. */
export default function WeaponStats({ base, tuned }: { base: WeaponDef; tuned: WeaponDef }) {
  const cells: { label: string; value: string; changed: boolean }[] = [
    { label: '伤害', value: tuned.lootAmmo ? `≤${LOOT_DAMAGE_CAP}` : `${Math.round(tuned.dmg)}`, changed: tuned.dmg !== base.dmg },
    { label: '射速', value: `${Math.round(tuned.rate * 60)} RPM`, changed: tuned.rate !== base.rate },
    { label: '弹匣', value: `${tuned.mag} 发`, changed: tuned.mag !== base.mag },
    { label: '射程', value: `${Math.round(tuned.range)}`, changed: tuned.range !== base.range },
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
          <dd data-changed={cell.changed} className={cn('font-num text-[12px] font-bold leading-tight', cell.changed ? 'text-[#9fe6ff]' : 'text-white/85')}>{cell.value}</dd>
        </div>
      ))}
    </dl>
  );
}

