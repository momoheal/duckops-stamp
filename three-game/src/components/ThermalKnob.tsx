import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { fmtMoney } from '../game/data';
import { motionReduced } from '../utils/motion';

const MIN_ANGLE = -140;
const SWEEP = 280;
const STEP = 500;
const DETENTS = 40;
const STOPS = [
  { at: 0, rgb: [34, 197, 94] },
  { at: .34, rgb: [59, 130, 246] },
  { at: .67, rgb: [249, 115, 22] },
  { at: 1, rgb: [239, 68, 68] },
];
const clamp = (value: number, high = 1) => Math.max(0, Math.min(high, value));
const normalize = (amount: number, max: number) => max > 0 ? clamp(amount / max) : 0;
const damping = (progress: number) => 1 + 7.5 * progress ** 2.15;
const angleFor = (progress: number) => MIN_ANGLE + progress * SWEEP;

function colorAt(progress: number) {
  const end = STOPS.findIndex((stop, i) => i > 0 && progress <= stop.at);
  const a = STOPS[end - 1], b = STOPS[end];
  const t = (progress - a.at) / (b.at - a.at);
  return a.rgb.map((channel, i) => Math.round(channel + (b.rgb[i] - channel) * t)).join(', ');
}

function point(radius: number, angle: number) {
  const radians = (angle - 90) * Math.PI / 180;
  return { x: 160 + radius * Math.cos(radians), y: 160 + radius * Math.sin(radians) };
}

function arc(radius: number, start: number, end: number) {
  if (Math.abs(end - start) < .05) return '';
  const a = point(radius, start), b = point(radius, end);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${radius} ${radius} 0 ${Math.abs(end - start) > 180 ? 1 : 0} ${end >= start ? 1 : 0} ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

const TICKS = Array.from({ length: DETENTS + 1 }, (_, i) => {
  const progress = i / DETENTS, angle = angleFor(progress);
  return { progress, a: point(i % 5 === 0 ? 119 : 124, angle), b: point(131, angle), color: `rgb(${colorAt(progress)})` };
});

export default function ThermalKnob({ amount, max, onChange, onDetent }: {
  amount: number; max: number; onChange: (amount: number) => void; onDetent?: () => void;
}) {
  const gradientId = useId();
  const stage = useRef<HTMLDivElement>(null);
  const active = useRef<SVGPathElement>(null);
  const tension = useRef<SVGPathElement>(null);
  const ticks = useRef<SVGGElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; angle: number } | null>(null);
  const callbacks = useRef({ onChange, onDetent });
  const model = useRef({
    max, amount, input: normalize(amount, max), target: normalize(amount, max),
    displayed: normalize(amount, max), frame: 0, lastTime: null as number | null, litTicks: -2,
  });

  function paint() {
    const dial = stage.current;
    if (!dial) return;
    const m = model.current;
    const angle = angleFor(m.displayed);
    const intended = angleFor(m.target);
    const moving = Math.abs(intended - angle) > .6;
    const heat = colorAt(m.displayed);
    dial.style.setProperty('--thermal-angle', `${angle.toFixed(2)}deg`);
    dial.style.setProperty('--thermal-accent', `rgb(${heat})`);
    dial.style.setProperty('--thermal-glow', `rgba(${heat}, ${(.38 + m.displayed * .42).toFixed(2)})`);
    const jitter = moving ? Math.max(0, m.displayed - .88) * 3 : 0;
    dial.style.setProperty('--thermal-jitter', `${((Math.random() - .5) * jitter).toFixed(2)}px`);
    dial.dataset.sparking = String(moving && m.displayed >= .67);
    active.current?.setAttribute('d', arc(140, MIN_ANGLE, angle));
    tension.current?.setAttribute('d', moving ? arc(147, angle, intended) : '');
    const lit = Math.floor((m.displayed + .005) * DETENTS);
    if (lit !== m.litTicks) {
      m.litTicks = lit;
      TICKS.forEach((tick, i) => ticks.current?.children[i]?.setAttribute('stroke', i <= lit ? tick.color : '#ffffff35'));
    }
  }

  function tick(now: number) {
    const m = model.current;
    m.frame = 0;
    const dt = Math.min(.05, Math.max(.001, (now - (m.lastTime ?? now - 16)) / 1000));
    m.lastTime = now;
    const followRate = Math.max(4.5, 22 / (1 + (damping(m.displayed) - 1) * .55));
    m.displayed += (m.target - m.displayed) * (1 - Math.exp(-followRate * dt));
    if (motionReduced() || Math.abs(m.target - m.displayed) < .0002) m.displayed = m.target;
    paint();
    if (m.displayed !== m.target) m.frame = requestAnimationFrame(tick);
    else m.lastTime = null;
  }

  function follow() {
    const m = model.current;
    if (motionReduced()) {
      cancelAnimationFrame(m.frame);
      m.frame = 0;
      m.lastTime = null;
      m.displayed = m.target;
      paint();
    } else if (!m.frame && m.displayed !== m.target) {
      m.frame = requestAnimationFrame(tick);
    }
  }

  useLayoutEffect(() => {
    callbacks.current = { onChange, onDetent };
  }, [onChange, onDetent]);

  useLayoutEffect(() => {
    const m = model.current;
    if (m.max !== max || m.amount !== amount) m.input = normalize(amount, max);
    m.max = max;
    m.amount = amount;
    m.target = normalize(amount, max);
    paint();
    follow();
  }, [amount, max]);

  function update(progress: number) {
    const m = model.current;
    if (!m.max) return;
    m.input = clamp(progress);
    const next = m.input === 1 ? m.max : clamp(Math.round(m.input * m.max / STEP) * STEP, m.max);
    if (next === m.amount) return;
    const detent = Math.floor(m.target * DETENTS);
    m.amount = next;
    m.target = normalize(next, m.max);
    if (Math.floor(m.target * DETENTS) !== detent) callbacks.current.onDetent?.();
    callbacks.current.onChange(next);
    paint();
    follow();
  }

  function applyDelta(degrees: number) {
    const input = model.current.input;
    const resistance = damping(input);
    update(input + degrees / (degrees > 0 ? resistance : 1 + (resistance - 1) * .45) / SWEEP);
  }

  useEffect(() => {
    const dial = stage.current;
    if (!dial) return;
    const onWheel = (event: WheelEvent) => {
      const delta = -event.deltaY || event.deltaX;
      if (!model.current.max || !delta || event.ctrlKey || event.metaKey || drag.current) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? dial.clientHeight : 1;
      applyDelta(delta * unit * .24);
    };
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    dial.addEventListener('wheel', onWheel, { passive: false });
    preference.addEventListener('change', follow);
    return () => {
      dial.removeEventListener('wheel', onWheel);
      preference.removeEventListener('change', follow);
      cancelAnimationFrame(model.current.frame);
      model.current.frame = 0;
      model.current.lastTime = null;
    };
  }, []);

  return (
    <div ref={stage} className="thermal-knob" role="slider" tabIndex={max ? 0 : -1} aria-disabled={!max}
      aria-label="出击预算旋钮" aria-valuemin={0} aria-valuemax={max}
      aria-valuenow={amount} aria-valuetext={`¥${fmtMoney(amount)}`}
      onPointerDown={(event) => {
        if (!max || !event.isPrimary || event.button !== 0 || drag.current) return;
        event.preventDefault();
        const target = event.currentTarget;
        const bounds = target.getBoundingClientRect();
        const x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2;
        drag.current = { id: event.pointerId, x, y, angle: Math.atan2(event.clientY - y, event.clientX - x) };
        target.focus({ preventScroll: true });
        target.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const pointer = drag.current;
        if (!pointer || pointer.id !== event.pointerId) return;
        const x = event.clientX - pointer.x, y = event.clientY - pointer.y;
        if (Math.hypot(x, y) < 4) return;
        const angle = Math.atan2(y, x);
        const delta = (angle - pointer.angle) * 180 / Math.PI;
        pointer.angle = angle;
        applyDelta(((delta + 540) % 360) - 180);
      }}
      onLostPointerCapture={(event) => { if (drag.current?.id === event.pointerId) drag.current = null; }}
      onKeyDown={(event) => {
        if (!max) return;
        const current = model.current.amount;
        const key = event.key;
        let value: number;
        if (key === 'ArrowRight' || key === 'ArrowUp') value = current + STEP;
        else if (key === 'ArrowLeft' || key === 'ArrowDown') value = current - STEP;
        else if (key === 'Home') value = 0;
        else if (key === 'End') value = max;
        else return;
        event.preventDefault();
        update(clamp(value, max) / max);
      }}>
      <span className="thermal-knob-glow" aria-hidden="true" />
      <svg className="thermal-knob-dial" viewBox="0 0 320 320" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="100%" x2="100%" y2="100%">
            {STOPS.map((stop) => <stop key={stop.at} offset={stop.at} stopColor={`rgb(${stop.rgb.join(',')})`} />)}
          </linearGradient>
        </defs>
        <path d={arc(140, MIN_ANGLE, angleFor(1))} stroke="#ffffff22" strokeWidth={6} />
        <path ref={active} stroke={`url(#${gradientId})`} strokeWidth={6} data-arc="active" />
        <path ref={tension} stroke="#ffffff80" strokeWidth={2.5} data-arc="tension" />
        <g ref={ticks}>
          {TICKS.map(({ progress, a, b }, i) => (
            <line key={progress} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={i % 5 === 0 ? 2.2 : 1.2} />
          ))}
        </g>
      </svg>
      <span className="thermal-knob-well" aria-hidden="true">
        <span className="thermal-knob-body">
          <span className="thermal-knob-knurl" />
          <span className="thermal-knob-cap">
            <span className="thermal-knob-indicator" />
            <span className="thermal-knob-core"><span /></span>
          </span>
        </span>
      </span>
      <span className="thermal-knob-sparks" aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}
