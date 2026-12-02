import { ENEMIES, fmtMoney } from '../game/data';
import type { RaidMapDef, RaidMapId } from '../game/map';
import Portrait from './Portrait';
import SelectionReel from './SelectionReel';

export function recommendedBudget(level: RaidMapDef) {
  return 35000 + level.requiredExtracts * 12000;
}

export default function ZoneReel({ zones, activeIndex, isLocked, onPick }: {
  zones: readonly RaidMapDef[];
  activeIndex: number;
  isLocked: (level: RaidMapDef) => boolean;
  onPick: (id: RaidMapId) => void;
}) {
  return <SelectionReel axis="vertical" label="战区列表" activeIndex={activeIndex} onPick={(i) => onPick(zones[i].id)}
    items={zones.map((level) => ({
      id: level.id, locked: isLocked(level), content: <>
        <i aria-hidden="true" />
        <span className="zone-card-title"><strong>{level.name}</strong><small>{level.difficulty} · 推荐预算 ¥{fmtMoney(recommendedBudget(level))}{isLocked(level) && <> · 正式撤离 {level.requiredExtracts} 次解锁</>}</small></span>
        <span className="zone-boss-chip"><Portrait id={level.boss} className="size-6" /><span>{ENEMIES[level.boss].name}</span></span>
      </>,
    }))} />;
}