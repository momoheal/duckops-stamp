import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export default function KitOptionsScroll({ children }: { children: ReactNode }) {
  const viewportId = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; offset: number } | null>(null);
  const [scrollbar, setScrollbar] = useState({ range: 0, position: 0, height: 0, top: 0 });

  const measure = useCallback(() => {
    const area = viewport.current;
    const rail = track.current;
    if (!area || !rail || !rail.clientHeight) return;
    const range = Math.max(0, area.scrollHeight - area.clientHeight);
    const height = range
      ? Math.min(rail.clientHeight, Math.max(44, Math.round(rail.clientHeight * area.clientHeight / area.scrollHeight)))
      : rail.clientHeight;
    const position = Math.max(0, Math.min(range, area.scrollTop));
    const top = range ? (rail.clientHeight - height) * position / range : 0;
    setScrollbar({ range, position, height, top });
  }, []);

  useLayoutEffect(() => {
    if (!viewport.current || !track.current || !content.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport.current);
    observer.observe(content.current);
    observer.observe(track.current);
    measure();
    return () => observer.disconnect();
  }, [measure]);

  const seek = (pointerY: number, offset: number) => {
    const rail = track.current;
    const area = viewport.current;
    if (!rail || !area) return;
    const travel = rail.clientHeight - scrollbar.height;
    if (travel <= 0) return;
    area.scrollTop = (pointerY - rail.getBoundingClientRect().top - offset) / travel * scrollbar.range;
  };

  return (
    <section className="kit-options" aria-label="选择配装">
      <div className="kit-options-scroll" id={viewportId} ref={viewport} onScroll={measure}>
        <div className="kit-options-content" ref={content}>{children}</div>
      </div>
      <div ref={track} className="kit-options-scrollbar" role="scrollbar" aria-label="配装栏滚动"
        aria-controls={viewportId} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={scrollbar.range}
        aria-valuenow={Math.round(scrollbar.position)} aria-disabled={!scrollbar.range} tabIndex={scrollbar.range ? 0 : -1}
        onPointerDown={(event) => {
          if (!scrollbar.range || !event.isPrimary || event.button !== 0) return;
          const rail = event.currentTarget;
          const relativeY = event.clientY - rail.getBoundingClientRect().top;
          const onThumb = relativeY >= scrollbar.top && relativeY <= scrollbar.top + scrollbar.height;
          const offset = onThumb ? relativeY - scrollbar.top : scrollbar.height / 2;
          drag.current = { id: event.pointerId, offset };
          rail.setPointerCapture(event.pointerId);
          if (!onThumb) seek(event.clientY, offset);
        }}
        onPointerMove={(event) => {
          if (drag.current?.id === event.pointerId) seek(event.clientY, drag.current.offset);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          const area = viewport.current;
          if (!area || !scrollbar.range) return;
          const increment = event.key === 'ArrowUp' ? -32 : event.key === 'ArrowDown' ? 32
            : event.key === 'PageUp' ? -area.clientHeight : event.key === 'PageDown' ? area.clientHeight : 0;
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? scrollbar.range
            : increment ? area.scrollTop + increment : null;
          if (next === null) return;
          event.preventDefault();
          area.scrollTop = next;
        }}>
        <span className="kit-options-thumb" aria-hidden="true" style={{ top: scrollbar.top, height: scrollbar.height }} />
      </div>
    </section>
  );
}
