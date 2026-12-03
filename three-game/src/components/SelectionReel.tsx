import { useEffect, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';

// Position and velocity are measured in cards and cards/second.
const DAMPING = .91;
const WHEEL_IDLE_MS = 95;
const FRAME_SECONDS = 1 / 60;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export default function SelectionReel({ items, activeIndex, onPick, label, axis = 'horizontal', highlight = true }: {
  items: readonly { id: string; locked?: boolean; content: ReactNode }[];
  activeIndex: number;
  onPick: (index: number) => void;
  label: string;
  axis?: 'horizontal' | 'vertical';
  highlight?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const wheel = useRef<HTMLSpanElement>(null);
  const motion = useRef({
    offset: activeIndex, velocity: 0, target: null as number | null, frame: 0,
    lastFrame: 0, lastWheel: -Infinity, pitch: 70, reduced: false,
  });
  const pointer = useRef<{ id: number; x: number; y: number; origin: number; last: number; at: number; dragging: boolean; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);
  const selection = useRef({ items, onPick });
  const lastIndex = Math.max(0, items.length - 1);

  useLayoutEffect(() => { selection.current = { items, onPick }; }, [items, onPick]);

  function paint() {
    const state = motion.current;
    const reel = viewport.current;
    const track = list.current;
    if (!reel || !track) return;
    const offset = state.offset * state.pitch;
    track.style.transform = `translate3d(${axis === 'horizontal' ? -offset : 0}px, ${axis === 'vertical' ? -offset : 0}px, 0)`;
    reel.dataset.offset = offset.toFixed(3);
    reel.dataset.velocity = (state.velocity * state.pitch).toFixed(3);
    if (wheel.current) {
      const percent = lastIndex ? clamp(state.offset / lastIndex, 0, 1) * 100 : 0;
      wheel.current.style[axis === 'horizontal' ? 'left' : 'top'] = axis === 'vertical'
        ? `calc(${percent}% + ${12 - percent * .24}px)` : `${percent}%`;
      if (axis === 'vertical') wheel.current.parentElement?.setAttribute('aria-valuenow', String(Math.round(state.offset)));
    }
    for (let i = 0; i < track.children.length; i++) {
      const row = track.children[i] as HTMLElement;
      const distance = i - state.offset;
      const focus = Math.max(0, 1 - Math.abs(distance));
      row.style.setProperty('--zone-focus', focus.toFixed(4));
      row.style.setProperty('--zone-side', clamp(distance, -1, 1).toFixed(4));
      row.style.zIndex = String(Math.round(focus * 10));
    }
  }

  function finish(index: number) {
    const state = motion.current;
    state.offset = index;
    state.velocity = 0;
    state.target = null;
    paint();
    const item = selection.current.items[index];
    if (item && !item.locked) selection.current.onPick(index);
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
      if (state.reduced || Math.abs(gap) < .004) {
        finish(state.target);
        return;
      }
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
    motion.current.offset = activeIndex;
    paint();
  }, [activeIndex, lastIndex]);

  useEffect(() => {
    const reel = viewport.current;
    const track = list.current;
    if (!reel || !track) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => { motion.current.reduced = preference.matches; };
    updatePreference();
    preference.addEventListener('change', updatePreference);
    const resize = new ResizeObserver(() => {
      motion.current.pitch = (track.firstElementChild as HTMLElement | null)?.[axis === 'horizontal' ? 'offsetWidth' : 'offsetHeight'] || 70;
      paint();
    });
    resize.observe(reel);

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || pointer.current?.dragging) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      const state = motion.current;
      const now = performance.now();
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (axis === 'horizontal' ? reel.clientWidth : reel.clientHeight) : 1;
      const shift = clamp(delta * multiplier / state.pitch * .6, -1.2, 1.2);
      const interval = clamp((now - state.lastWheel) / 1000, .045, .115);
      state.target = null;
      state.lastWheel = now;
      state.offset = overscroll(state.offset + shift);
      state.velocity = state.reduced ? 0 : clamp(state.velocity * .22 + shift / interval * .32, -10, 10);
      paint();
      schedule();
    };
    reel.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stop();
      resize.disconnect();
      preference.removeEventListener('change', updatePreference);
      reel.removeEventListener('wheel', onWheel);
    };
  }, [lastIndex, axis]);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    stop();
    suppressClick.current = false;
    const now = performance.now();
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: motion.current.offset,
      last: motion.current.offset, at: now, dragging: false, horizontal: false };
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.dragging) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (axis === 'horizontal' && Math.abs(dy) > Math.abs(dx)) return;
      start.dragging = true;
      start.horizontal = Math.abs(dx) > Math.abs(dy);
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const state = motion.current;
    const now = performance.now();
    const next = overscroll(start.origin - (start.horizontal ? dx : dy) / state.pitch);
    const speed = clamp((next - start.last) / Math.max(.008, (now - start.at) / 1000), -11, 11);
    state.velocity = state.reduced ? 0 : state.velocity * .28 + speed * .72;
    state.offset = next;
    start.last = next;
    start.at = now;
    paint();
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    pointer.current = null;
    if (event.type !== 'pointerup' || performance.now() - start.at > 100) motion.current.velocity = 0;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (start.dragging || Math.abs(motion.current.offset - Math.round(motion.current.offset)) > .004) schedule();
  }

  function moveRail(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = clamp((event.clientY - bounds.top - 12) / Math.max(1,bounds.height-24),0,1);
    motion.current.offset = fraction * lastIndex;
    paint();
  }

  return (
    <div className={axis === 'vertical' ? 'zone-reel stagger-in' : 'selection-reel stagger-in'} ref={viewport}
      onPointerDown={begin} onPointerMove={drag} onPointerUp={release} onPointerCancel={release}
      onLostPointerCapture={(event) => { if (event.target === event.currentTarget) release(event); }}
      onPointerLeave={(event) => { if (!pointer.current?.dragging) release(event); }}
      onFocusCapture={(event) => {
        if (!event.target.matches(':focus-visible') || (event.relatedTarget && event.currentTarget.contains(event.relatedTarget))) return;
        if (Math.abs(motion.current.offset - activeIndex) > .004) goTo(activeIndex);
      }}
      onClickCapture={(event) => {
        if (event.detail && suppressClick.current) { event.stopPropagation(); suppressClick.current = false; }
      }}
      onKeyDown={(event) => {
        const direction = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1
          : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : 0;
        if (!direction) return;
        event.preventDefault();
        const anchor = event.target instanceof HTMLElement ? event.target.closest('li')?.dataset.index : undefined;
        for (let i = Number(anchor ?? activeIndex) + direction; i >= 0 && i <= lastIndex; i += direction) {
          if (items[i]?.locked) continue;
          list.current?.children[i]?.querySelector('button')?.focus({ preventScroll: true });
          goTo(i);
          break;
        }
      }}>
      <ul className={axis === 'vertical' ? 'war-table-roster' : 'selection-reel-track'} ref={list} aria-label={label}>
        {items.map((item, i) => (
          <li key={item.id} data-index={i}>
            <button type="button" className={axis === 'vertical' ? 'lobby-card zone-card' : 'selection-reel-card'}
              disabled={item.locked} tabIndex={i === activeIndex ? 0 : -1} aria-pressed={highlight && i === activeIndex} onClick={() => goTo(i)}>
              {item.content}
            </button>
          </li>
        ))}
      </ul>
      {axis === 'vertical' ? (
        <div className="zone-scroll-rail" role="slider" tabIndex={0} aria-label={label + '滚动位置'}
          aria-orientation="vertical" aria-valuemin={0} aria-valuemax={lastIndex} aria-valuenow={activeIndex}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.stopPropagation();
            stop();
            event.currentTarget.setPointerCapture(event.pointerId);
            moveRail(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) moveRail(event);
          }}
          onLostPointerCapture={() => finish(Math.round(motion.current.offset))}
          onKeyDown={(event) => {
            const index = Math.round(motion.current.offset);
            const next = event.key === 'ArrowUp' ? index-1 : event.key === 'ArrowDown' ? index+1
              : event.key === 'Home' ? 0 : event.key === 'End' ? lastIndex : null;
            if (next === null) return;
            event.preventDefault();
            event.stopPropagation();
            goTo(clamp(next,0,lastIndex));
          }}>
          <span ref={wheel} />
        </div>
      ) : <div className="selection-reel-rail" aria-hidden="true"><span ref={wheel} /></div>}
    </div>
  );
}
