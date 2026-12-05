import { useCallback, useMemo, useState } from 'react';
import ZoneReel, { recommendedBudget } from './ZoneReel';
import { ENEMIES, fmtMoney } from '../game/data';
import { RAID_MAPS, type RaidMapDef, type RaidMapId } from '../game/map';
import MapPreview3D, { MAP_MARKER_COLORS } from './MapPreview3D';
import Portrait from './Portrait';
import FlipCard from './FlipCard';
import PageControls from './PageControls';

const zones = RAID_MAPS.filter((level) => level.id !== 'vehicleRange');

function BossBriefing({ bosses, zoneName }: { bosses: readonly (keyof typeof ENEMIES)[]; zoneName: string }) {
  const [page, setPage] = useState(0);
  const boss = ENEMIES[bosses[page]];
  return (
    <>
      <header className="pl-flip-heading"><h3>战区首领</h3><p>{zoneName}</p></header>
      <article className="zone-boss-briefing" aria-live="polite">
        <Portrait id={boss.id} className="zone-briefing-portrait" />
        <div>
          <h4>{boss.name}</h4>
          <p>{'生命值 ' + boss.hp + ' · 护甲 ' + boss.armor}</p>
          <p>{boss.encounter?.warning}</p>
        </div>
      </article>
      <PageControls page={page} pages={bosses.length} onPage={setPage} />
    </>
  );
}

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
      <FlipCard mode="fade" className="war-table-chart" frontLabel="翻回战区地图" backLabel="查看首领介绍"
        back={<BossBriefing key={active.id} zoneName={active.name} bosses={bosses} />}
        front={(visible) => <>
        <header className="pl-flip-heading"><h3>{active.name}</h3><p>{active.theme}</p></header>
        <div className="radar-screen">
          <MapPreview3D map={map} level={active} showMarkers={markers} visible={visible} />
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
        <div className="zone-detail-copy">
          <span className="zone-budget">{'推荐预算 ¥' + fmtMoney(recommendedBudget(active))}</span>
          <p className="zone-vehicle-status" role="status">
            {vehicleCount ? '载具站 · 可驾驶点位：' + vehicleCount : '载具站：无'}
          </p>
        </div>
        </>} />
      <ZoneReel zones={zones} activeIndex={activeIndex} isLocked={isLocked} onPick={onPick} />
    </div>
  );
}
