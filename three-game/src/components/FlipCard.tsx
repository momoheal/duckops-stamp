import { useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

export default function FlipCard({ className, frontLabel, backLabel, front, back, mode = 'flip' }: {
  className: string;
  frontLabel: string;
  backLabel: string;
  front: ReactNode | ((visible: boolean) => ReactNode);
  mode?: 'flip' | 'fade';
  back: ReactNode;
}) {
  const [flipped, setFlipped] = useState(false);
  const facesId = useId();
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const turn = () => setFlipped((previous) => !previous);

  const rememberPointer = (event: PointerEvent<HTMLDivElement>) => {
    pointerStart.current = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  };
  const turnOnTap = (event: MouseEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start || !(event.target instanceof Element) || event.target.closest('button, input, label, a')) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 8) turn();
  };

  return (
    <section className={'pl-flip-card ' + className} data-flipped={flipped} data-mode={mode} data-face={flipped ? 'back' : 'front'}>
      <button type="button" className="lobby-button pl-flip-toggle" aria-controls={facesId}
        onClick={turn}>
        <span aria-hidden="true">↻</span>{flipped ? frontLabel : backLabel}
      </button>
      <div className="pl-flip-faces" id={facesId} onPointerDown={rememberPointer} onClick={turnOnTap}>
        <div className="pl-flip-face pl-flip-front glass-panel" inert={flipped} aria-hidden={flipped}>{typeof front === 'function' ? front(!flipped) : front}</div>
        <div className="pl-flip-face pl-flip-back glass-panel" inert={!flipped} aria-hidden={!flipped}>{back}</div>
      </div>
    </section>
  );
}
