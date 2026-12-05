import { useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { fmtMoney } from '../game/data';
import type { RaidMapDef, RaidMapId } from '../game/map';
import Portrait from './Portrait';
import { formatZoneUnlock, useLocale } from '../i18n';

export function recommendedBudget(level: RaidMapDef) {
  return 35000 + level.requiredExtracts * 12000;
}

// Damping constant for wheel / drag inertia (per 60fps frame).
const DAMPING = .91;
const WHEEL_IDLE_MS = 95;
const FRAME_SECONDS = 1 / 60;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export default function ZoneReel({ zones, activeIndex, isLocked, onPick }: {
  zones: readonly RaidMapDef[];
  activeIndex: number;
  isLocked: (level: RaidMapDef) => boolean;
  onPick: (id: RaidMapId) => void;
}) {
  const locale = useLocale();
  const listId = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const wheel = useRef<HTMLSpanElement>(null);
  const rows = zones;
  const lastIndex = Math.max(0, rows.length - 1);
  const selectedId = zones[activeIndex]?.id;
  const selectedIndex = Math.max(0, rows.findIndex((zone) => zone.id === selectedId));

  // offset is measured in rows; velocity in rows/second.
  const motion = useRef({
    offset: selectedIndex, velocity: 0, target: null as number | null, frame: 0,
    lastFrame: 0, lastWheel: -Infinity, pitch: 70, reduced: false,
  });
  const pointer = useRef<{ id: number; x: number; y: number; origin: number; last: number; at: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);
  const selection = useRef({ rows, onPick, isLocked });
  useLayoutEffect(() => { selection.current = { rows, onPick, isLocked }; }, [rows, onPick, isLocked]);

  function paint() {
    const state = motion.current;
    const rail = viewport.current;
    const track = list.current;
    if (!rail || !track) return;
    const offset = state.offset * state.pitch;
    const limit = Math.max(0, track.scrollHeight - rail.clientHeight);
    const top = clamp(offset, 0, limit);
    track.style.transform = `translate3d(0, ${-top}px, 0)`;
    rail.dataset.offset = state.offset.toFixed(3);
    rail.dataset.velocity = (state.velocity * state.pitch).toFixed(3);
    if (wheel.current) {
      const thumb = wheel.current;
      const railHeight = rail.clientHeight;
      const ratio = track.scrollHeight ? railHeight / track.scrollHeight : 1;
      const height = clamp(railHeight * ratio, 40, railHeight);
      const travel = Math.max(0, railHeight - height);
      const progress = limit ? top / limit : 0;
      thumb.style.height = height.toFixed(1) + 'px';
      thumb.style.transform = `translateY(${(progress * travel).toFixed(1)}px)`;
      thumb.parentElement?.setAttribute('aria-valuenow', String(Math.round(state.offset)));
    }
  }

  function finish(index: number) {
    const state = motion.current;
    state.offset = index;
    state.velocity = 0;
    state.target = null;
    paint();
    const item = selection.current.rows[index];
    if (!item || selection.current.isLocked(item)) return;
    selection.current.onPick(item.id);
  }

  function schedule() {
    const state = motion.current;
    if (state.frame) return;
    state.lastFrame = performance.now();
    state.frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    const state = motion.current;
    const dt = clamp((now - state.lastFrame) / 1000, 0, .035);
    state.lastFrame = now;
    state.frame = 0;
    if (pointer.current?.dragging) return;
    if (state.target === null && now - state.lastWheel < WHEEL_IDLE_MS) {
      state.frame = requestAnimationFrame(tick);
      return;
    }
    if (state.target === null) {
      if (!state.reduced && state.offset >= 0 && state.offset <= lastIndex && Math.abs(state.velocity) > .19) {
        state.offset += state.velocity * dt;
        state.velocity *= DAMPING ** (dt / FRAME_SECONDS);
      } else {
        state.target = clamp(Math.round(state.offset), 0, lastIndex);
        state.velocity = 0;
      }
    }
    if (state.target !== null) {
      const gap = state.target - state.offset;
      if (state.reduced || Math.abs(gap) < .004) { finish(state.target); return; }
      state.offset += gap * (1 - Math.exp(-19 * dt));
    }
    paint();
    state.frame = requestAnimationFrame(tick);
  }

  function stop() {
    const state = motion.current;
    cancelAnimationFrame(state.frame);
    state.frame = 0;
    state.target = null;
    state.velocity = 0;
    state.lastWheel = -Infinity;
  }

  function goTo(index: number) {
    stop();
    const state = motion.current;
    if (state.reduced) { finish(index); return; }
    state.target = index;
    schedule();
  }

  function overscroll(offset: number) {
    const edge = clamp(offset, 0, lastIndex);
    const distance = offset - edge;
    return motion.current.reduced ? edge : edge + distance * .38 / (1 + Math.abs(distance) * .52);
  }

  useLayoutEffect(() => {
    stop();
    motion.current.offset = selectedIndex;
    paint();
  }, [selectedId, lastIndex]);

  useEffect(() => {
    const rail = viewport.current;
    const track = list.current;
    if (!rail || !track) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { motion.current.reduced = preference.matches; };
    update();
    preference.addEventListener('change', update);
    const resize = new ResizeObserver(() => {
      motion.current.pitch = (track.firstElementChild as HTMLElement | null)?.offsetHeight || 70;
      paint();
    });
    resize.observe(rail);
    resize.observe(track);
    const row = track.firstElementChild;
    if (row) resize.observe(row);

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || pointer.current?.dragging) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      const state = motion.current;
      const now = performance.now();
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rail.clientHeight : 1;
      const shift = clamp(delta * multiplier / state.pitch * .6, -1.2, 1.2);
      const interval = clamp((now - state.lastWheel) / 1000, .045, .115);
      state.target = null;
      state.lastWheel = now;
      state.offset = overscroll(state.offset + shift);
      state.velocity = state.reduced ? 0 : clamp(state.velocity * .22 + shift / interval * .32, -10, 10);
      paint();
      schedule();
    };
    rail.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stop();
      resize.disconnect();
      preference.removeEventListener('change', update);
      rail.removeEventListener('wheel', onWheel);
    };
  }, [lastIndex]);

  const begin = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    stop();
    suppressClick.current = false;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: motion.current.offset,
      last: motion.current.offset, at: performance.now(), dragging: false };
  }, []);

  const drag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    const dy = event.clientY - start.y;
    if (!start.dragging) {
      if (Math.max(Math.abs(dy), Math.abs(event.clientX - start.x)) < 6) return;
      start.dragging = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const state = motion.current;
    const now = performance.now();
    const next = overscroll(start.origin - dy / state.pitch);
    const speed = clamp((next - start.last) / Math.max(.008, (now - start.at) / 1000), -11, 11);
    state.velocity = state.reduced ? 0 : state.velocity * .28 + speed * .72;
    state.offset = next;
    start.last = next;
    start.at = now;
    paint();
  }, []);

  const release = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    pointer.current = null;
    if (event.type !== 'pointerup' || performance.now() - start.at > 100) motion.current.velocity = 0;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (start.dragging || Math.abs(motion.current.offset - Math.round(motion.current.offset)) > .004) schedule();
  }, []);

  function slideRail(event: React.PointerEvent<HTMLDivElement>) {
    const rail = viewport.current;
    const track = list.current;
    if (!rail || !track) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const thumb = wheel.current;
    const height = thumb?.offsetHeight ?? 40;
    const travel = Math.max(1, bounds.height - height);
    const fraction = clamp((event.clientY - bounds.top - height / 2) / travel, 0, 1);
    const limit = Math.max(0, track.scrollHeight - rail.clientHeight);
    motion.current.offset = limit ? fraction * limit / motion.current.pitch : 0;
    paint();
  }

  return (
    <div className="zone-board">
      <div className="zone-board-viewport zone-reel stagger-in" ref={viewport}
        onPointerDown={begin} onPointerMove={drag} onPointerUp={release} onPointerCancel={release}
        onLostPointerCapture={(event) => { if (event.target === event.currentTarget) release(event); }}
        onPointerLeave={(event) => { if (!pointer.current?.dragging) release(event); }}
        onFocusCapture={(event) => {
          if (!event.target.matches(':focus-visible') || (event.relatedTarget && event.currentTarget.contains(event.relatedTarget))) return;
          if (Math.abs(motion.current.offset - selectedIndex) > .004) goTo(selectedIndex);
        }}
        onClickCapture={(event) => {
          if (event.detail && suppressClick.current) { event.stopPropagation(); suppressClick.current = false; }
        }}>
        <ol ref={list} id={listId} className="zone-board-list" aria-label="战区列表" onKeyDown={(event) => {
          const direction = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1
            : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : 0;
          if (!direction) return;
          event.preventDefault();
          const anchor = event.target instanceof HTMLElement ? Number(event.target.closest('li')?.dataset.index ?? selectedIndex) : selectedIndex;
          for (let i = anchor + direction; i >= 0 && i <= lastIndex; i += direction) {
            if (isLocked(rows[i])) continue;
            list.current?.children[i]?.querySelector('button')?.focus({ preventScroll: true });
            goTo(i);
            break;
          }
        }}>
          {rows.map((level, index) => {
            const locked = isLocked(level);
            return (
              <li key={level.id} data-index={index}>
                <button type="button" className="lobby-button zone-board-button" data-zone-id={level.id}
                  aria-pressed={level.id === selectedId} disabled={locked} tabIndex={index === selectedIndex ? 0 : -1}
                  onClick={() => { if (!suppressClick.current) goTo(index); }}
                  onFocus={() => { if (Math.abs(motion.current.offset - index) > .004) goTo(index); }}>
                  <Portrait id={level.boss} className="zone-board-portrait" />
                  <span className="zone-board-copy">
                    <strong>{level.name}</strong>
                    <span className="zone-board-meta">
                      <small>{level.difficulty}</small>
                      <small>{'推荐预算 ¥' + fmtMoney(recommendedBudget(level))}</small>
                      {locked && <small className="zone-unlock">{formatZoneUnlock(level.requiredExtracts, locale)}</small>}
                    </span>
                    <small className="zone-board-loot">{level.loot}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <div className="zone-scroll-rail" role="slider" tabIndex={0} aria-label="战区列表滚动位置"
        aria-orientation="vertical" aria-valuemin={0} aria-valuemax={lastIndex} aria-valuenow={selectedIndex}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.stopPropagation();
          stop();
          event.currentTarget.setPointerCapture(event.pointerId);
          slideRail(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) slideRail(event);
        }}
        onLostPointerCapture={() => finish(clamp(Math.round(motion.current.offset), 0, lastIndex))}
        onKeyDown={(event) => {
          const index = Math.round(motion.current.offset);
          const next = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1
            : event.key === 'Home' ? 0 : event.key === 'End' ? lastIndex : null;
          if (next === null) return;
          event.preventDefault();
          event.stopPropagation();
          goTo(clamp(next, 0, lastIndex));
        }}>
        <span ref={wheel} />
      </div>
    </div>
  );
}
