import * as THREE from 'three';
import { Game } from '../../../three-game/src/game/game';
import { LOADOUTS, type CharacterUpgrades } from '../../../three-game/src/game/data';
import { WorldRenderer3D } from '../../../three-game/src/game/render3d';
import { touchLayout, type Action } from '../../../three-game/src/game/input';
import type { Input } from '../../../three-game/src/game/input';
import type { Sfx } from '../../../three-game/src/game/audio';

type TapCanvas = HTMLCanvasElement & { addEventListener?: (type: string, fn: (...args: any[]) => void) => void };
type TouchPoint = { identifier?: number; id?: number; clientX: number; clientY: number };
type TapEvent = { touches?: TouchPoint[]; changedTouches?: TouchPoint[] };
type TapApi = Record<string, any>;
type ScreenState = 'title' | 'playing' | 'paused' | 'gameover';

const UPGRADES: CharacterUpgrades = { capacity: 0, rollCd: 0, speed: 0 };
const ACTIONS: { id: Action; label: string }[] = [
  { id: 'roll', label: '翻滚' }, { id: 'reload', label: '换弹' }, { id: 'heal', label: '治疗' },
  { id: 'grenade', label: '投掷' }, { id: 'throwableNext', label: '切雷' }, { id: 'swap', label: '切枪' },
];

class TapInput {
  readonly keys = new Set<string>();
  readonly held = new Set<string>();
  readonly btnPointers = new Map<number, string>();
  readonly moveS = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  readonly aimS = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  readonly pressed = new Set<string>();
  touchMode = true;
  mouseX = -1000;
  mouseY = -1000;
  mouseDown = false;
  W = 1;
  H = 1;
  layout = touchLayout(1, 1);
  interactVisible = false;
  vehicleControls: 'air' | 'ground' | 'sidearm' | null = null;
  hasHealing = true;
  hasGrenade = true;
  hasThrowableNext = true;
  hasSecondWeapon = true;
  enabled = false;
  bagOpen = false;
  dropLowestEnabled = false;
  onPause: () => void = () => {};
  onMute: () => void = () => {};
  onBagDrop: (index: number) => void = () => {};
  onBagDropLowest: () => void = () => {};
  onBagClose: () => void = () => {};

  setSize(width: number, height: number) {
    this.W = width;
    this.H = height;
    this.layout = touchLayout(width, height);
  }

  reset() {
    this.keys.clear(); this.held.clear(); this.btnPointers.clear(); this.pressed.clear();
    this.moveS.id = -1; this.aimS.id = -1; this.mouseDown = false;
  }

  consume(action: Action) {
    if (!this.pressed.has(action)) return false;
    this.pressed.delete(action);
    return true;
  }

  moveVec(out: { x: number; y: number }) {
    const stick = this.moveS;
    if (stick.id < 0) { out.x = 0; out.y = 0; return; }
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy;
    const length = Math.hypot(dx, dy), radius = this.layout.stickR;
    if (length < radius * .12) { out.x = 0; out.y = 0; return; }
    const magnitude = Math.min(1, (length / radius - .12) / .6);
    out.x = dx / length * magnitude; out.y = dy / length * magnitude;
  }

  aimMag() { return this.aimS.id < 0 ? 0 : Math.min(1, Math.hypot(this.aimS.x - this.aimS.ox, this.aimS.y - this.aimS.oy) / this.layout.stickR); }
  aimActive() { return this.aimS.id >= 0 && this.aimMag() > .15; }
  aimAngle() { return Math.atan2(this.aimS.y - this.aimS.oy, this.aimS.x - this.aimS.ox); }
  firing() { return this.aimS.id >= 0 && this.aimMag() > .42; }
}

class TapWorldRenderer3D extends WorldRenderer3D {
  private uiScene = new THREE.Scene();
  private uiCamera = new THREE.OrthographicCamera(0, 1, 1, 0, .1, 10);
  private uiTexture: THREE.CanvasTexture;
  private uiPlane: THREE.Mesh;
  private uiWidth = 1;
  private uiHeight = 1;

  constructor(worldCanvas: HTMLCanvasElement, uiCanvas: HTMLCanvasElement) {
    super(worldCanvas);
    this.uiTexture = new THREE.CanvasTexture(uiCanvas);
    this.uiTexture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: this.uiTexture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.uiPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.uiPlane.position.z = 0;
    this.uiScene.add(this.uiPlane);
    this.resize(1, 1);
  }

  override resize(width: number, height: number) {
    super.resize(width, height);
    this.uiWidth = Math.max(1, width); this.uiHeight = Math.max(1, height);
    this.uiCamera.left = 0; this.uiCamera.right = this.uiWidth;
    this.uiCamera.top = this.uiHeight; this.uiCamera.bottom = 0;
    this.uiCamera.near = .1; this.uiCamera.far = 10;
    this.uiCamera.position.set(0, 0, 2); this.uiCamera.lookAt(0, 0, 0);
    this.uiCamera.updateProjectionMatrix();
    this.uiPlane.geometry.dispose();
    this.uiPlane.geometry = new THREE.PlaneGeometry(this.uiWidth, this.uiHeight);
    this.uiPlane.position.set(this.uiWidth / 2, this.uiHeight / 2, 0);
  }

  renderWithUi(game: Game) {
    super.render(game);
    this.uiTexture.needsUpdate = true;
    const renderer = (this as any).gl as THREE.WebGLRenderer;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.uiScene, this.uiCamera);
    renderer.autoClear = true;
  }

  override dispose() {
    this.uiPlane.geometry.dispose();
    (this.uiPlane.material as THREE.Material).dispose();
    this.uiTexture.dispose();
    this.uiScene.clear();
    super.dispose();
  }
}

function touchId(point: TouchPoint, fallback: number) { return point.identifier ?? point.id ?? fallback; }

export function boot(tap: TapApi, screenCanvas: HTMLCanvasElement, root: Record<string, any>) {
  const uiCanvas = tap.createCanvas() as HTMLCanvasElement;
  for (const canvas of [screenCanvas, uiCanvas] as TapCanvas[]) {
    if (typeof canvas.addEventListener !== 'function') canvas.addEventListener = () => {};
  }
  const info = tap.getWindowInfo?.() ?? tap.getSystemInfoSync?.() ?? {};
  const pixelRatio = Math.max(1, Math.min(1.75, Number(info.pixelRatio) || 1));
  const width = Math.max(1, Number(info.windowWidth || (screenCanvas.width / pixelRatio) || 960));
  const height = Math.max(1, Number(info.windowHeight || (screenCanvas.height / pixelRatio) || 540));
  const windowShim = root.window || root;
  windowShim.devicePixelRatio = pixelRatio;
  root.window = windowShim;
  screenCanvas.width = Math.round(width * pixelRatio); screenCanvas.height = Math.round(height * pixelRatio);
  uiCanvas.width = Math.round(width * pixelRatio); uiCanvas.height = Math.round(height * pixelRatio);
  console.info('[DuckOps] Viewport configured.', {
    width, height, pixelRatio, canvasWidth: screenCanvas.width, canvasHeight: screenCanvas.height,
    deviceOrientation: info.deviceOrientation,
  });

  const ctx = uiCanvas.getContext('2d', { alpha: true }) as CanvasRenderingContext2D;
  if (!ctx) throw new Error('Tap offscreen Canvas 2D context is unavailable.');
  const input = new TapInput();
  input.setSize(width, height);
  const silentSfx = { play() {}, beep() {}, setMuted() {}, unlock() {} } as unknown as Sfx;
  const game = new Game(silentSfx, input as unknown as Input);
  game.viewW = width; game.viewH = height;
  game.cam.base = Math.max(0.5, Math.min(1.7, Math.sqrt((width * height) / 680000)));
  let state: ScreenState = 'title';
  let lastResult: any = null;
  const renderer = new TapWorldRenderer3D(screenCanvas, uiCanvas);
  renderer.resize(width, height);
  const gl = (renderer as any).gl.getContext() as WebGLRenderingContext;
  const glVersion = gl.getParameter(gl.VERSION);
  console.info('[DuckOps] 3D renderer ready.', { width, height, glVersion, three: '0.162.0' });
  const project = (x: number, y: number, z = 0) => renderer.worldToScreen(game, x, y, z);
  const noOpDeploy = () => {};

  const startRaid = () => {
    input.reset();
    game.startRaid(LOADOUTS[0].id, false, 'island', 'duck', undefined, UPGRADES);
    state = 'playing'; input.enabled = true;
  };
  const pause = () => { if (state === 'playing') { state = 'paused'; input.enabled = false; input.reset(); } };
  input.onPause = pause;
  game.onGameOver = (result) => { lastResult = result; state = 'gameover'; input.enabled = false; input.reset(); };

  const buttonHit = (x: number, y: number) => {
    const layout = input.layout;
    if (Math.hypot(x - layout.pause.x, y - layout.pause.y) < layout.pause.r * 1.6) return 'pause';
    if (input.interactVisible && Math.hypot(x - layout.interact.x, y - layout.interact.y) < layout.interact.r * 1.3) return 'interact';
    for (const button of layout.btns) if (Math.hypot(x - button.x, y - button.y) < button.r * 1.2) return button.id;
    return null;
  };
  const activeTouches = new Map<number, 'move' | 'aim' | 'button'>();
  const begin = (point: TouchPoint, fallback: number) => {
    const id = touchId(point, fallback), x = point.clientX, y = point.clientY;
    if (state !== 'playing') {
      if (state === 'title' || state === 'gameover') startRaid();
      else if (state === 'paused') { state = 'playing'; input.enabled = true; }
      return;
    }
    const hit = buttonHit(x, y);
    if (hit === 'pause') { pause(); return; }
    if (hit) {
      input.pressed.add(hit);
      input.held.add(hit);
      input.btnPointers.set(id, hit);
      activeTouches.set(id, 'button');
      return;
    }
    const stick = x < width * .5 ? input.moveS : input.aimS;
    if (stick.id < 0) Object.assign(stick, { id, ox: x, oy: y, x, y });
    activeTouches.set(id, x < width * .5 ? 'move' : 'aim');
  };
  const move = (point: TouchPoint, fallback: number) => {
    const id = touchId(point, fallback), role = activeTouches.get(id);
    if (!role || role === 'button') return;
    const stick = role === 'move' ? input.moveS : input.aimS;
    if (stick.id !== id) return;
    stick.x = point.clientX; stick.y = point.clientY;
    const radius = input.layout.stickR;
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, length = Math.hypot(dx, dy);
    if (length > radius * 1.25) {
      const shift = (length - radius * 1.25) / length;
      stick.ox += dx * shift; stick.oy += dy * shift;
    }
  };
  const end = (point: TouchPoint, fallback: number) => {
    const id = touchId(point, fallback), role = activeTouches.get(id);
    if (role === 'move' && input.moveS.id === id) input.moveS.id = -1;
    if (role === 'aim' && input.aimS.id === id) input.aimS.id = -1;
    const button = input.btnPointers.get(id);
    if (button) { input.held.delete(button); input.btnPointers.delete(id); }
    activeTouches.delete(id);
  };
  tap.onTouchStart?.((event: TapEvent) => (event.changedTouches || event.touches || []).forEach((point, index) => begin(point, index)));
  tap.onTouchMove?.((event: TapEvent) => (event.changedTouches || event.touches || []).forEach((point, index) => move(point, index)));
  tap.onTouchEnd?.((event: TapEvent) => (event.changedTouches || event.touches || []).forEach((point, index) => end(point, index)));
  tap.onTouchCancel?.((event: TapEvent) => (event.changedTouches || event.touches || []).forEach((point, index) => end(point, index)));
  tap.onHide?.(() => pause());
  tap.setPreferredFramesPerSecond?.(60);

  const roundedPanel = (x: number, y: number, w: number, h: number, fill = 'rgba(9,14,18,.80)') => {
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(231,193,104,.5)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + .75, y + .75, w - 1.5, h - 1.5);
  };
  const text = (value: string, x: number, y: number, size: number, color = '#f4f0e6', align: CanvasTextAlign = 'left', weight = 600) => {
    ctx.font = `${weight} ${size}px sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.fillText(value, x, y);
  };
  const drawButton = (x: number, y: number, r: number, label: string, active = false) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = active ? 'rgba(255,202,88,.55)' : 'rgba(13,19,22,.70)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = active ? '#ffe28b' : 'rgba(255,255,255,.68)'; ctx.stroke();
    text(label, x, y, Math.max(11, Math.min(16, r * .66)), '#fff8e8', 'center', 700);
  };
  const drawUi = (dt: number) => {
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (state === 'title') {
      ctx.fillStyle = 'rgba(8,12,15,.40)'; ctx.fillRect(0, 0, width, height);
      roundedPanel(width * .30, height * .22, width * .40, height * .55, 'rgba(8,13,16,.78)');
      text('鸭鸭鸭行动 3D', width / 2, height * .34, Math.max(28, height * .075), '#f9df9b', 'center', 800);
      text('Tap 小游戏测试版 · 单人撤离行动', width / 2, height * .45, Math.max(15, height * .035), '#d6dedb', 'center');
      roundedPanel(width * .39, height * .55, width * .22, height * .12, 'rgba(143,90,30,.84)');
      text('轻触开始行动', width / 2, height * .61, Math.max(17, height * .04), '#fff5d7', 'center', 800);
      text('左侧移动 · 右侧瞄准并开火', width / 2, height * .72, Math.max(12, height * .026), '#c6ceca', 'center');
      return;
    }
    if (state === 'playing') {
      const p = game.player, weapon = p.weapons[p.cur];
      roundedPanel(14, 14, Math.min(270, width * .32), 94);
      text(`生命 ${Math.max(0, Math.ceil(p.hp))}/${p.maxHp}`, 28, 34, 16, '#f2eee2');
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(28, 48, Math.min(236, width * .27), 12);
      ctx.fillStyle = '#cb5549'; ctx.fillRect(28, 48, Math.min(236, width * .27) * Math.max(0, p.hp / p.maxHp), 12);
      text(`护甲 ${Math.max(0, Math.ceil(p.armor))}  ·  击倒 ${game.stats.kills}`, 28, 78, 14, '#d7e2eb');
      roundedPanel(width / 2 - 80, 14, 160, 42);
      text(`${Math.max(0, Math.ceil(game.timeLimit - game.t))} 秒`, width / 2, 35, 21, '#ffe28b', 'center', 800);
      roundedPanel(width - 180, height - 88, 164, 68);
      text(weapon ? `${weapon.def.name}  ${weapon.ammo}/${weapon.def.mag}` : '无武器', width - 98, height - 54, 14, '#f7eddb', 'center');
      text(`撤离价值 ${Math.round(game.lootValue).toLocaleString('zh-CN')}`, width / 2, 76, 14, '#a6efc3', 'center');
      const l = input.layout;
      ctx.beginPath(); ctx.arc(l.moveHint.x, l.moveHint.y, l.stickR, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,14,18,.22)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(l.aimHint.x, l.aimHint.y, l.stickR, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,14,18,.18)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.24)'; ctx.stroke();
      if (input.moveS.id >= 0) { ctx.beginPath(); ctx.arc(input.moveS.x, input.moveS.y, 23, 0, Math.PI * 2); ctx.fillStyle = 'rgba(250,216,137,.56)'; ctx.fill(); }
      if (input.aimS.id >= 0) { ctx.beginPath(); ctx.arc(input.aimS.x, input.aimS.y, 23, 0, Math.PI * 2); ctx.fillStyle = 'rgba(250,216,137,.56)'; ctx.fill(); }
      for (const b of l.btns) {
        const item = ACTIONS.find((action) => action.id === b.id);
        if (item) drawButton(b.x, b.y, b.r, item.label, input.held.has(b.id));
      }
      drawButton(l.pause.x, l.pause.y, l.pause.r, '暂停');
      if (input.interactVisible) drawButton(l.interact.x, l.interact.y, l.interact.r, '交互');
      if (game.banner && game.banner.t < 2) {
        roundedPanel(width * .30, 112, width * .40, 54, 'rgba(8,13,16,.73)');
        text(game.banner.text, width / 2, 130, 17, game.banner.color, 'center', 800);
        text(game.banner.sub, width / 2, 151, 12, '#e4e1d9', 'center');
      }
      return;
    }
    ctx.fillStyle = 'rgba(5,9,12,.66)'; ctx.fillRect(0, 0, width, height);
    roundedPanel(width * .31, height * .26, width * .38, height * .48, 'rgba(8,13,16,.90)');
    const paused = state === 'paused';
    text(paused ? '行动暂停' : (lastResult?.outcome === 'extract' ? '成功撤离' : '行动结束'), width / 2, height * .38, Math.max(26, height * .06), '#f9df9b', 'center', 800);
    if (!paused && lastResult) text(`击倒 ${lastResult.kills ?? game.stats.kills}  ·  物资价值 ${Math.round(lastResult.value ?? game.lootValue).toLocaleString('zh-CN')}`, width / 2, height * .49, Math.max(14, height * .03), '#e3e5dd', 'center');
    roundedPanel(width * .40, height * .58, width * .20, height * .11, 'rgba(143,90,30,.84)');
    text(paused ? '轻触继续' : '轻触再来一局', width / 2, height * .635, Math.max(16, height * .036), '#fff5d7', 'center', 800);
    if (paused) text('测试版：触摸继续即可返回行动', width / 2, height * .72, 12, '#c6ceca', 'center');
  };

  const nextFrame = root.requestAnimationFrame.bind(root);
  const renderFrame = (now: number) => {
    const dt = lastFrame === null ? 1 / 60 : Math.min(.1, Math.max(.001, (now - lastFrame) / 1000));
    lastFrame = now;
    input.hasHealing = game.player?.bandages + game.player?.medkits > 0;
    input.hasGrenade = game.player?.throwables ? Object.values(game.player.throwables).some((count) => count > 0) : false;
    input.hasThrowableNext = input.hasGrenade;
    input.hasSecondWeapon = !!game.player?.weapons?.[1];
    input.dropLowestEnabled = (game.player?.backpack?.length ?? 0) > 0;
    if (state === 'playing') {
      if (input.consume('bag')) { game.bagOpen = !game.bagOpen; input.bagOpen = game.bagOpen; }
      game.update(Math.min(dt, 1 / 30));
      if (game.ended && state === 'playing') { state = 'gameover'; input.enabled = false; }
    } else if (state === 'title') game.updateDemo(dt);
    drawUi(dt);
    renderer.renderWithUi(game);
    if (!firstFrameRendered) {
      firstFrameRendered = true;
      console.info('[DuckOps] First frame rendered.', { screen: state, glVersion });
    }
    nextFrame(renderFrame);
  };
  let lastFrame: number | null = null;
  let firstFrameRendered = false;
  nextFrame(renderFrame);
  console.log('[DuckOps] Tap mini-game test build started.', { width, height, renderer: info.renderer, glVersion });
}
