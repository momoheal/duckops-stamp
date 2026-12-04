import { useCallback, useMemo, useState } from 'react';
import ZoneReel, { recommendedBudget } from './ZoneReel';
import { ENEMIES, fmtMoney } from '../game/data';
import { RAID_MAPS, type RaidMapDef, type RaidMapId } from '../game/map';
import MapPreview3D, { MAP_MARKER_COLORS } from './MapPreview3D';
import Portrait from './Portrait';

const zones = RAID_MAPS.filter((level) => level.id !== 'vehicleRange');

export default function LevelPicker({ selected, extracts, debugMode, onPick }: { selected: RaidMapId; extracts: number; debugMode: boolean; onPick: (id: RaidMapId) => void }) {
  const [markers, setMarkers] = useState(true);
  const activeIndex = Math.max(0, zones.findIndex((level) => level.id === selected));
  const active = zones[activeIndex];
  const bosses = active.bosses ?? [active.boss];
  const hasRoyalPair = bosses.includes('duckKing') && bosses.includes('broodQueen');
  const map = useMemo(() => active.build(), [active]);
  // Match in-game vehicle interaction eligibility and exclude hostile emplacements.
  const vehicleCount = map.vehicleSpots?.filter((spot) => !spot.hostile).length ?? 0;
  const isLocked = useCallback((level: RaidMapDef) => !debugMode && extracts < level.requiredExtracts, [debugMode, extracts]);

  return (
    <div className="war-table">
      <section className="war-table-chart glass-panel stagger-in" aria-label={active.name}>
        <div className="radar-screen">
          <MapPreview3D map={map} level={active} showMarkers={markers} />
          <span className="radar-crosshair" aria-hidden="true" />
        </div>
        <div className="zone-map-controls">
          <label className="radar-toggle"><input type="checkbox" role="switch" checked={markers}
            onChange={(event) => setMarkers(event.currentTarget.checked)} /><span>战术标记</span></label>
          {markers && (
            <ul className="zone-map-legend" aria-label="战术标记图例">
              {([
                ['enemy', '普通敌人'], ['boss', '首领'],
                ['royal', '鸭王与孵巢鸭后'], ['exit', '候选撤离点'],
              ] as const).filter(([kind]) => kind !== 'royal' || hasRoyalPair).map(([kind, label]) => (
                <li key={kind}><i data-marker={kind} style={{ backgroundColor: MAP_MARKER_COLORS[kind] }} />{label}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="war-table-intel">
          <div className="zone-detail-copy">
            <strong>{active.name}</strong><p>{active.theme}</p>
            <span className="zone-budget">推荐预算 ¥{fmtMoney(recommendedBudget(active))}</span>
            <p className="zone-vehicle-status" role="status">
              {vehicleCount ? `载具站：有 · ${vehicleCount} 个可驾驶点位` : '载具站：无'}
            </p>
          </div>
          <div className="war-table-boss">
            <div className="zone-boss-portraits">
              {bosses.map((id) => <Portrait key={id} id={id} className="size-8" />)}
            </div>
            <div className="zone-boss-names">{bosses.map((id) => (
              <span key={id}>{ENEMIES[id].name}</span>
            ))}</div>
          </div>
        </div>
      </section>
      <ZoneReel zones={zones} activeIndex={activeIndex} isLocked={isLocked} onPick={onPick} />
    </div>
  );
}
