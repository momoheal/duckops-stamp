import { useCallback, useMemo, useState } from 'react';
import ZoneReel, { recommendedBudget } from './ZoneReel';
import { ENEMIES, fmtMoney } from '../game/data';
import { RAID_MAPS, type RaidMapDef, type RaidMapId } from '../game/map';
import { VEHICLES, type VehicleKind } from '../game/vehicles';
import MapPreview3D, { MAP_MARKER_COLORS } from './MapPreview3D';
import Portrait from './Portrait';
import FlipCard from './FlipCard';
import PageControls from './PageControls';

const zones = RAID_MAPS.filter((level) => level.id !== 'vehicleRange');

/** 可驾驶载具的型号（去重），用于取代「几个点位」的计数说法。 */
function driveableVehicles(map: ReturnType<RaidMapDef['build']>) {
  const kinds: VehicleKind[] = [];
  for (const spot of map.vehicleSpots ?? []) {
    if (spot.hostile || kinds.includes(spot.kind)) continue;
    kinds.push(spot.kind);
  }
  return kinds;
}

function BossBriefing({ bosses, zoneName }: { bosses: readonly (keyof typeof ENEMIES)[]; zoneName: string }) {
  const [page, setPage] = useState(0);
  const boss = ENEMIES[bosses[page]];
  return (
    <section className="zone-boss-section" aria-label="战区首领">
      <h4 className="zone-boss-caption">战区首领<span>{zoneName}</span></h4>
      <article className="zone-boss-briefing" aria-live="polite">
        <Portrait id={boss.id} className="zone-briefing-portrait" />
        <div>
          <h5>{boss.name}</h5>
          <p>{'生命值 ' + boss.hp + ' · 护甲 ' + boss.armor}</p>
          <p>{boss.encounter?.warning}</p>
        </div>
      </article>
      <PageControls page={page} pages={bosses.length} onPage={setPage} />
    </section>
  );
}

/** 翻转卡背面：把推荐预算/战利品/载具型号等情报从地图卡正面挪进来，给地图腾出空间。 */
function ZoneIntel({ zone, vehicles, bosses }: {
  zone: RaidMapDef;
  vehicles: readonly VehicleKind[];
  bosses: readonly (keyof typeof ENEMIES)[];
}) {
  return (
    <>
      <header className="pl-flip-heading zone-intel-heading"><h3>{zone.name}</h3><p>{zone.theme}</p></header>
      <dl className="zone-intel-list">
        <div data-field="difficulty"><dt>难度</dt><dd>{zone.difficulty}</dd></div>
        <div data-field="budget"><dt>推荐预算</dt><dd>¥{fmtMoney(recommendedBudget(zone))}</dd></div>
        <div data-field="loot"><dt>战利品</dt><dd>{zone.loot}</dd></div>
        <div data-field="vehicle">
          <dt>可驾驶载具</dt>
          <dd>{vehicles.length ? vehicles.map((kind) => VEHICLES[kind].name).join(' · ') : '无载具站'}</dd>
        </div>
      </dl>
      <BossBriefing key={zone.id} zoneName={zone.name} bosses={bosses} />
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
  const vehicles = useMemo(() => driveableVehicles(map), [map]);
  const isLocked = useCallback((level: RaidMapDef) => !debugMode && extracts < level.requiredExtracts, [debugMode, extracts]);

  return (
    <div className="war-table">
      <FlipCard mode="fade" className="war-table-chart" frontLabel="翻回战区地图" backLabel="查看战区情报"
        back={<ZoneIntel key={active.id} zone={active} vehicles={vehicles} bosses={bosses} />}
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
        </>} />
      <ZoneReel zones={zones} activeIndex={activeIndex} isLocked={isLocked} onPick={onPick} />
    </div>
  );
}
