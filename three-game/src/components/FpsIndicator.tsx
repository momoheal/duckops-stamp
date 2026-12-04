import { useEffect, useState } from 'react';

export default function FpsIndicator() {
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    let frameId: number;
    let frames = 0;
    let start = performance.now();
    const tick = (now: number) => {
      frames++;
      const elapsed = now - start;
      if (elapsed >= 1000) {
        setFps(Math.round(frames * 1000 / elapsed));
        frames = 0;
        start = now;
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, []);

  return <div className="fps-indicator" aria-label="实时帧率">{fps ?? '–'} FPS</div>;
}
