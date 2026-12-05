import { useLayoutEffect, useRef } from 'react';
import { fmtMoney } from '../game/data';
import type { RaidMapDef, RaidMapId } from '../game/map';
import Portrait from './Portrait';
import { formatZoneUnlock, useLocale } from '../i18n';

export function recommendedBudget(level: RaidMapDef) {
  return 35000 + level.requiredExtracts * 12000;
}

export default function ZoneReel({ zones, activeIndex, isLocked, onPick }: {
  zones: readonly RaidMapDef[];
  activeIndex: number;
  isLocked: (level: RaidMapDef) => boolean;
  onPick: (id: RaidMapId) => void;
}) {
  const locale = useLocale();
  const reel = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const list = reel.current;
    const rail = list?.parentElement;
    const row = list?.firstElementChild;
    if (!rail || !row || !list) return;
    const fitRows = () => {
      const { rowGap, paddingTop, paddingBottom } = getComputedStyle(list);
      const gap = parseFloat(rowGap);
      const padding = parseFloat(paddingTop) + parseFloat(paddingBottom);
      const pitch = row.getBoundingClientRect().height + gap;
      if (pitch <= gap) return;
      const rows = Math.max(1, Math.floor((rail.clientHeight - padding + gap) / pitch));
      list.style.maxHeight = rows * pitch - gap + padding + 'px';
    };
    const resize = new ResizeObserver(fitRows);
    resize.observe(rail);
    resize.observe(row);
    fitRows();
    return () => resize.disconnect();
  }, []);

  useLayoutEffect(() => {
    const list = reel.current;
    const selected = list?.children[activeIndex] as HTMLElement | undefined;
    if (!list || !selected) return;
    if (selected.offsetTop >= list.scrollTop && selected.offsetTop + selected.offsetHeight <= list.scrollTop + list.clientHeight) return;
    const padding = parseFloat(getComputedStyle(list).paddingTop);
    list.scrollTo({ top: selected.offsetTop - padding, behavior: 'instant' });
  }, [activeIndex]);

  return (
    <div className="zone-board">
      <ol ref={reel} className="zone-board-list" aria-label="战区列表" onKeyDown={(event) => {
        const direction = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1
          : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : 0;
        if (!direction || !(event.target instanceof HTMLElement)) return;
        const target = event.target;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.findIndex((button) => button.contains(target));
        const next = index < 0 ? undefined : buttons[index + direction];
        event.preventDefault();
        if (next) {
          next.focus({ preventScroll: true });
          next.click();
        }
      }}>
        {zones.map((level, index) => {
          const locked = isLocked(level);
          return (
            <li key={level.id}>
              <button type="button" className="lobby-button zone-board-button" data-zone-id={level.id}
                aria-pressed={index === activeIndex} disabled={locked} onClick={() => onPick(level.id)}>
                <Portrait id={level.boss} className="zone-board-portrait" />
                <span className="zone-board-copy">
                  <strong>{level.name}</strong>
                  <span className="zone-board-meta">
                    <small>{level.difficulty}</small>
                    <small>{'推荐预算 ¥' + fmtMoney(recommendedBudget(level))}</small>
                  </span>
                  {locked && <small className="zone-unlock">{formatZoneUnlock(level.requiredExtracts, locale)}</small>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
