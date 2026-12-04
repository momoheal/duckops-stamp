import { useEffect, useRef, useState } from 'react';
import type { Sfx } from '../game/audio';
import type { WeaponDef } from '../game/data';
import { weaponIconDataUrl } from '../game/gear-icons';
import { modWeapon, TUNE_LABELS, type TuneType } from '../game/warehouse';
import GunPreview3D, { type TrialMotion } from './GunPreview3D';

type Shot = { at: number; impacts: { x: number; y: number }[] };
const randomCentered = () => Math.random() + Math.random() - 1;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function trialProfile(base: WeaponDef, mods: TuneType[]) {
  const gun = modWeapon(base, mods);
  const heavy = mods.includes('heavy');
  const overload = mods.includes('overload');
  return {
    gun,
    gap: 1000 / (gun.rate * (heavy ? .86 : 1)),
    reloadMs: Math.round(gun.reload * 1000),
    spread: Math.sqrt(gun.spread) * (mods.includes('match') ? .69 : 1),
    kick: clamp(.5 + gun.kick * .082, .55, 1.6) * (heavy ? 1.55 : overload ? 1.36 : 1),
    flash: (base.blast ? 1.4 : base.pellets > 1 ? 1.24 : 1) * (heavy ? 1.45 : overload ? 1.3 : 1),
    feed: mods.includes('belt') ? '弹链供弹' : mods.includes('drum') ? '弹鼓供弹' : '标准供弹',
    quick: mods.includes('quick'),
  };
}

export default function MuseumTrial({ base, mods, sfx }: { base: WeaponDef; mods: TuneType[]; sfx: Sfx }) {
  const [profile] = useState(() => trialProfile(base, mods));
  const { gun, gap, reloadMs, spread, kick, flash, feed, quick } = profile;
  const [ammo, setAmmo] = useState(gun.mag);
  const [continuous, setContinuous] = useState(false);
  const [reloading, setReloading] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useRef<TrialMotion>({ kick: 0, reload: 0, muzzleX: .76, muzzleY: .45 });
  const state = useRef({
    ammo: gun.mag, continuous: false, reloadAt: null as number | null, next: 0, shotAt: -Infinity,
    shots: [] as Shot[],
  });

  function fire(now: number) {
    const run = state.current;
    if (run.reloadAt !== null || run.ammo === 0 || now < run.next) return;
    run.ammo--;
    run.next = now + gap;
    run.shotAt = now;
    run.shots.push({
      at: now,
      impacts: Array.from({ length: Math.min(gun.pellets, 12) }, () => ({
        x: randomCentered() * spread, y: randomCentered() * spread,
      })),
    });
    setAmmo(run.ammo);
    sfx.play(gun.sound, undefined, undefined, .55);
    if (run.ammo === 0) {
      run.continuous = false;
      setContinuous(false);
    }
  }

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    const stage = element?.parentElement;
    const gunStage = stage?.querySelector<HTMLElement>('.museum-trial-gun-stage');
    if (!element || !ctx || !stage || !gunStage) return;
    let frame = 0;
    let width = 0, height = 0, gunWidth = 0;
    let dirty = true;
    const resize = new ResizeObserver(() => {
      width = stage.clientWidth;
      height = stage.clientHeight;
      gunWidth = gunStage.clientWidth;
      const dpr = Math.min(devicePixelRatio, 1.5);
      element.width = Math.round(width * dpr);
      element.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dirty = true;
    });
    resize.observe(stage);

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const run = state.current;
      if (run.continuous) fire(now);
      if (run.reloadAt !== null && now - run.reloadAt >= reloadMs) {
        run.reloadAt = null;
        run.ammo = gun.mag;
        setAmmo(run.ammo);
        setReloading(false);
      }
      motion.current.reload = run.reloadAt === null ? 0 : clamp((now - run.reloadAt) / reloadMs, 0, 1);
      motion.current.kick = kick * Math.max(0, 1 - (now - run.shotAt) / 175);
      if (!dirty && !run.shots.length && run.reloadAt === null) return;
      dirty = false;
      ctx.clearRect(0, 0, width, height);
      const bx = gunWidth + (width - gunWidth) / 2;
      const by = height * .48;
      const size = Math.min(height * .43, (width - gunWidth) * .43);
      const muzzleX = motion.current.muzzleX * gunWidth;
      const muzzleY = motion.current.muzzleY * height;
      for (const ring of [1, .72, .44, .15]) {
        ctx.beginPath();
        ctx.arc(bx, by, size * ring, 0, Math.PI * 2);
        // 毛绒主题：靶环/准星/弹着点改成线色与红色，落在奶油毡布靶面上才看得清。
        ctx.strokeStyle = ring === .15 ? '#e2604a' : '#b98a55a8';
        ctx.stroke();
      }
      const reticle = clamp(size * spread * .85, 3, size * .4);
      ctx.strokeStyle = '#4b3323';
      ctx.beginPath();
      ctx.moveTo(bx - reticle, by); ctx.lineTo(bx - 2, by);
      ctx.moveTo(bx + 2, by); ctx.lineTo(bx + reticle, by);
      ctx.moveTo(bx, by - reticle); ctx.lineTo(bx, by - 2);
      ctx.moveTo(bx, by + 2); ctx.lineTo(bx, by + reticle);
      ctx.stroke();
      const wasActive = run.shots.length > 0;
      run.shots = run.shots.filter((shot) => now - shot.at < 1750);
      dirty = wasActive && !run.shots.length;
      for (const shot of run.shots) {
        const age = Math.max(0, now - shot.at);
        const power = Math.max(0, 1 - age / 110);
        if (power > 0) {
          ctx.fillStyle = `rgba(255,170,60,${power * .85})`;
          ctx.beginPath();
          ctx.ellipse(muzzleX + 6, muzzleY, (8 + 14 * power) * flash, (3 + 6 * power) * flash, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255,205,105,${power})`;
          ctx.fillRect(muzzleX - 1, muzzleY - 1, 13 * power * flash, 3 * flash);
        }
        if (age < 390 && gun.sound !== 'explosion') {
          const t = age / 390;
          ctx.save();
          ctx.translate(muzzleX - gunWidth * .19 - 26 * t, muzzleY - Math.sin(t * Math.PI) * 24 + 28 * t);
          ctx.rotate(t * 11);
          ctx.fillStyle = `rgba(214,140,60,${1 - t})`;
          ctx.fillRect(-4, -1.5, 8, 3);
          ctx.restore();
        }
        for (const hit of shot.impacts) {
          const x = bx + hit.x * size * 2.5, y = by + hit.y * size * 2.5;
          if (age < 135) {
            ctx.beginPath();
            ctx.moveTo(muzzleX, muzzleY); ctx.lineTo(x, y);
            ctx.strokeStyle = `rgba(143,98,56,${(1 - age / 135) * .72})`;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(x, y, gun.blast && age < 240 ? 3 + age * .09 : age < 125 ? 4 : 2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(226,96,74,${Math.max(0, 1 - age / 1750) * (age < 125 ? .94 : .48)})`;
          ctx.fill();
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [flash, gun, kick, reloadMs, spread]);

  function toggleContinuous() {
    sfx.unlock();
    const run = state.current;
    run.continuous = !run.continuous;
    setContinuous(run.continuous);
    if (run.continuous) fire(performance.now());
  }

  function reload() {
    sfx.unlock();
    const run = state.current;
    if (run.reloadAt !== null || run.ammo === gun.mag) return;
    run.continuous = false;
    run.reloadAt = performance.now();
    setContinuous(false);
    setReloading(true);
    sfx.play('reload', undefined, undefined, .55);
  }

  return (
    <section className="museum-trial" aria-label="试射面板">
      <div className="museum-trial-readout">
        <h3>{base.name}</h3>
        <p>生效改装 · {mods.length ? mods.map((mod) => TUNE_LABELS[mod]).join(' / ') : '未改装'}</p>
        <p>{feed} · {Math.round(60000 / gap)} RPM · 换弹 {(reloadMs / 1000).toFixed(2)} 秒</p>
      </div>
      <div className="museum-trial-stage">
        <div className="museum-trial-gun-stage">
          <img src={weaponIconDataUrl(gun.id)} alt="" />
          <GunPreview3D weaponId={gun.id} mods={mods} className="museum-gun" trialMotion={motion} />
        </div>
        <div className="museum-trial-target" aria-hidden="true" />
        <canvas ref={canvas} aria-hidden="true" />
      </div>
      <div className="museum-trial-controls">
        <output data-feed={feed} aria-label="试射弹药">
          <span className="museum-feed-meter" aria-hidden="true">
            <i style={{ width: `${ammo / gun.mag * 100}%` }} />
          </span>
          <strong>{ammo}</strong> / {gun.mag}
        </output>
        <button type="button" disabled={reloading || !ammo || continuous}
          onClick={() => { sfx.unlock(); fire(performance.now()); }}>试射一发</button>
        <button type="button" aria-pressed={continuous} disabled={reloading || !ammo} onClick={toggleContinuous}>{continuous ? '停止连发' : '连续试射'}</button>
        <button type="button" disabled={reloading || ammo === gun.mag} onClick={reload}>{reloading ? (quick ? '拉环换弹中' : '换弹中') : '换弹'}</button>
      </div>
    </section>
  );
}
