/**
 * 微信小游戏入口 —— 鸭鸭鸭行动 3D（Three.js 版）。
 *
 * 装配方式与 React 版 GameView.tsx 一致：
 *   Game(纯逻辑) + WorldRenderer3D(WebGL 主画面) + Renderer(Canvas 2D HUD overlay)
 *   + Input(虚拟摇杆) + Sfx/Music(合成音频)。
 *
 * 小游戏只有一张上屏 canvas，因此：
 *   - 第 1 张 wx.createCanvas() 上屏，跑 WebGL；
 *   - 第 2 张 wx.createCanvas() 是离屏 2D canvas，承载 HUD overlay；
 *   - 每帧把 HUD canvas 作为纹理，用同一个 WebGL 上下文叠加渲染到主画面。
 */
import { fakeElement } from './adapter';
import * as THREE from 'three';
import { Game, type RaidResult } from '../game/game';
import { WorldRenderer3D } from '../game/render3d';
import { Renderer } from '../game/render';
import { Input } from '../game/input';
import { Sfx } from '../game/audio';
import { Music, trackFor } from '../game/music';
import { LOADOUTS, findLoadout } from '../game/data';
import { getRaidMap, type RaidMapId } from '../game/map';
import { insertScore, loadSave, writeSave, type SaveData, type ScoreEntry } from '../game/storage';
import { changeStock, moveSupplies, normalizeSupplies } from '../game/warehouse';
import { VEHICLES } from '../game/vehicles';
import { drawUi, hitUi, type Hit, type MenuScreen } from './ui';

// ============================================================================
// 启动健壮性 / 运行时错误可视化（真机排障专用，不改动任何玩法逻辑）
// ----------------------------------------------------------------------------
// 原理：小游戏只有第一张 canvas 上屏；HUD canvas 是离屏的，必须经 WebGL
// fullscreen quad 合成才可见。因此诊断层统一写 renderer.ctx（HUD canvas），
// 再走与正常帧相同的合成通道；WebGL2 初始化失败时退回到直接在 glCanvas 上取
// 2D 上下文拷贝，保证失败分支也有持续可读信息。
// ============================================================================
type Stage = 'boot' | 'canvas' | 'webgl' | 'renderer' | 'firstFrame' | 'running';
const STAGE_TEXT: Record<Stage, string> = {
  boot: '引导',
  canvas: '创建画布',
  webgl: '初始化 WebGL（Three.js）',
  renderer: '装配渲染器',
  firstFrame: '首帧渲染',
  running: '运行中',
};
let stage: Stage = 'boot';
let diagDirty = true;
let fatalText = '';
let firstFramePassed = false;

function setStage(next: Stage) {
  stage = next;
  diagDirty = true;
}

/** 统一错误通道：主循环 catch、WebGL 初始化 catch、wx 钩子都写这里。只保留前 6 行。 */
function recordError(tag: string, err: unknown) {
  let raw: string;
  try {
    raw = err instanceof Error
      ? (err.stack || err.message || String(err))
      : (err && typeof err === 'object' && 'reason' in err
        ? String((err as { reason: unknown }).reason)
        : String(err));
  } catch {
    raw = '<unprintable error>';
  }
  const head = raw.split('\n').slice(0, 6).join('\n');
  fatalText = fatalText ? fatalText + '\n' + tag + ' ' + head : tag + ' ' + head;
  diagDirty = true;
}

// 钩子尽量早装；老基础库可能没有这两个 API，可选调用 + try/catch 双保险，
// 绝不因为装钩子本身抛错而中断启动。
try {
  wx.onError?.((err) => { try { recordError('[wx.onError]', err); } catch { /* noop */ } });
  wx.onUnhandledRejection?.((res) => {
    try { recordError('[wx.onUnhandledRejection]', res && res.reason ? res.reason : res); } catch { /* noop */ }
  });
} catch {
  /* 钩子安装失败不影响启动 */
}

const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
const W = info.windowWidth;
const H = info.windowHeight;

const glCanvas = wx.createCanvas(); // 上屏：WebGL
const hudCanvas = wx.createCanvas(); // 离屏：2D HUD
setStage('canvas');

const sfx = new Sfx();
const music = new Music();
const input = new Input(fakeElement as unknown as HTMLElement);
input.touchMode = true;
input.enabled = false;
input.setSize(W, H);
input.onPause = () => pause();

const game = new Game(sfx, input);
let world: WorldRenderer3D;
let worldFailed = false;
// WebGL2 起不来时，上屏 canvas 可能还没被 GL 占用；尽力取一张 2D 上下文，
// 用于把 HUD canvas 上的诊断信息真正画到屏幕上（离屏 canvas 用户看不到）。
let glFallbackCtx: CanvasRenderingContext2D | null = null;
setStage('webgl');
try {
  world = new WorldRenderer3D(glCanvas);
  setStage('renderer');
} catch (err) {
  // 旧版 iOS 微信不支持 WebGL2（Three.js r187 硬依赖）→ 给出可读提示而非白屏
  console.error('WebGL init failed', err);
  recordError('[WebGL2 init]', err);
  worldFailed = true;
  world = null as unknown as WorldRenderer3D;
  try {
    const c = glCanvas.getContext('2d') as CanvasRenderingContext2D | null;
    if (c) {
      glFallbackCtx = c;
      const d = info.pixelRatio || 1;
      glCanvas.width = Math.round(W * d);
      glCanvas.height = Math.round(H * d);
    }
  } catch {
    /* 已被 GL 占用或取上下文失败：放弃该兜底，不影响主流程 */
  }
}
const renderer = new Renderer(hudCanvas, true);
renderer.bind(game);
if (!worldFailed) {
  game.groundFromScreen = (x, y) => world.screenToWorld(game, x, y);
}
const project = (x: number, y: number, height?: number) => world.worldToScreen(game, x, y, height);

// ---- HUD overlay → WebGL 合成（同一 GL 上下文，fullscreen quad） ----
const glRenderer = worldFailed ? null : (world as unknown as { gl: THREE.WebGLRenderer }).gl;
const hudScene = new THREE.Scene();
const hudCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const hudTexture = new THREE.CanvasTexture(hudCanvas);
hudTexture.colorSpace = THREE.SRGBColorSpace;
hudTexture.minFilter = THREE.LinearFilter;
hudTexture.magFilter = THREE.LinearFilter;
hudTexture.generateMipmaps = false;
const hudQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.MeshBasicMaterial({ map: hudTexture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
);
hudScene.add(hudQuad);

// ---- 诊断层绘制：只写 HUD canvas，合成时机由调用方控制 ----
function drawDiagOnHud() {
  try {
    const ctx = renderer.ctx;
    ctx.setTransform(renderer.dpr, 0, 0, renderer.dpr, 0, 0);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    if (stage !== 'running') {
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(0, 0, W, 32);
      ctx.font = '600 16px monospace';
      ctx.fillStyle = '#8dffc1';
      ctx.fillText('stage: ' + stage + ' / ' + STAGE_TEXT[stage], 12, 8);
    }
    if (fatalText) {
      const fs = Math.max(13, Math.round(Math.min(W, H) * 0.032));
      ctx.font = '700 ' + fs + 'px monospace';
      const lines = fatalText.split('\n');
      const lh = Math.round(fs * 1.3);
      const boxH = lh * lines.length + 18;
      const boxW = Math.min(W - 12, 960);
      ctx.fillStyle = '#8b0000';
      ctx.fillRect(6, H - boxH - 6, boxW, boxH);
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i].slice(0, 110), 14, H - boxH - 6 + 9 + i * lh);
      }
    }
    // 还原 canvas 文本状态，避免污染下一帧的正常 HUD 绘制
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  } catch {
    /* 诊断绘制本身失败绝不能反过来打断主循环 */
  }
}

/** 把 HUD canvas 推上屏：与正常帧完全相同的合成通道，失败时走 2D 兜底。 */
function presentHud() {
  try {
    hudTexture.needsUpdate = true;
    if (glRenderer) {
      glRenderer.autoClear = false;
      glRenderer.render(hudScene, hudCamera);
      glRenderer.autoClear = true;
    } else if (glFallbackCtx) {
      const cw = Math.round(W * renderer.dpr);
      const ch = Math.round(H * renderer.dpr);
      if (glFallbackCtx.canvas.width !== cw || glFallbackCtx.canvas.height !== ch) {
        glFallbackCtx.canvas.width = cw;
        glFallbackCtx.canvas.height = ch;
      }
      glFallbackCtx.setTransform(1, 0, 0, 1, 0, 0);
      glFallbackCtx.drawImage(hudCanvas, 0, 0);
    }
  } catch {
    /* 合成失败已被上层 catch 记录，这里不再抛 */
  }
}

// ---- 存档与状态 ----
let save: SaveData = loadSave();
let screen: MenuScreen = 'menu';
let mapId: RaidMapId = 'island';
let result: RaidResult | null = null;
let rank = -1;
let hits: Hit[] = [];
let lastTime = Date.now();
let musicCombatHold = 0;
let stats = { time: 0, value: 0, kills: 0, items: 0 };

function affordableLoadout(id: string, stash: number) {
  const kit = findLoadout(id);
  return kit && kit.cost <= stash ? kit : LOADOUTS[0];
}

function commit(s: SaveData) {
  save = s;
  writeSave(s);
}

function captureStats() {
  stats = {
    time: game.timeLimit - game.t,
    value: game.lootValue,
    kills: game.stats.kills,
    items: game.player.backpack.length,
  };
}

function setScreen(next: MenuScreen) {
  screen = next;
  input.enabled = next === 'playing';
  input.reset();
}

// ---- 战局经济结算（与 App.tsx 同一套规则，仓库/军械库 UI 留待下一版） ----
game.onGameOver = (r: RaidResult) => {
  if (screen === 'result') return;
  const s = save;
  rank = -1;
  if (r.mode === 'range') {
    result = r;
    setScreen('result');
    return;
  }
  if (r.training) {
    const reward = r.outcome === 'extract' && !s.trainingCompleted ? r.value : 0;
    if (reward) commit({ ...s, stash: s.stash + reward, trainingCompleted: true, firstRun: false });
    result = r;
    setScreen('result');
    return;
  }
  const ok = r.outcome === 'extract';
  const stash = s.stash + (ok ? r.cashValue + r.kitCost : 0);
  const gear = ok ? [...r.usedGear, ...r.foundGear] : [];
  let items = s.warehouse.items;
  for (const item of gear) items = changeStock(items, item, 1);
  let supplies = normalizeSupplies(s.warehouse.supplies);
  if (ok) supplies = moveSupplies(moveSupplies(supplies, r.usedSupplies, 1), r.foundSupplies, 1);
  let scores = s.scores;
  if (r.score > 0) {
    const entry: ScoreEntry = {
      score: r.score, outcome: r.outcome, value: ok ? r.value : 0, kills: r.kills,
      time: Math.round(r.time), date: Date.now(), kit: r.kit, mapId: r.mapId, characterId: r.characterId,
      best: ok ? r.best?.name : undefined, bestIcon: ok ? r.best?.icon : undefined, bestR: ok ? r.best?.rarity : undefined,
    };
    const res = insertScore(s.scores, entry);
    scores = res.list;
    rank = res.rank;
  }
  commit({
    ...s, stash, scores,
    extracts: s.extracts + (ok ? 1 : 0),
    bestValue: Math.max(s.bestValue, ok ? r.value : 0),
    warehouse: { ...s.warehouse, items, supplies },
  });
  if (rank === 0) wx.vibrateShort?.();
  result = r;
  setScreen('result');
};

// ---- 屏幕动作 ----
function deploy(training: boolean) {
  if (screen === 'playing') return;
  const isRange = mapId === 'vehicleRange';
  if (!training && !isRange && getRaidMap(mapId).requiredExtracts > save.extracts) {
    wx.showToast({ title: `需正式撤离 ${getRaidMap(mapId).requiredExtracts} 次解锁`, icon: 'none' });
    return;
  }
  sfx.unlock();
  music.unlock();
  if (isRange) {
    game.startRange(save.characterId);
    setScreen('playing');
    return;
  }
  const k = affordableLoadout(save.kit, save.stash);
  if (!training) commit({ ...save, stash: save.stash - k.cost, kit: k.id, raids: save.raids + 1, firstRun: false });
  result = null;
  game.startRaid(k.id, training, mapId, save.characterId, undefined, save.upgrades);
  setScreen('playing');
}

function startRange() {
  sfx.unlock();
  music.unlock();
  result = null;
  game.startRange(save.characterId);
  setScreen('playing');
}

function toMenu() {
  game.startDemo();
  music.setPaused(false);
  result = null;
  setScreen('menu');
}

function pause() {
  if (screen !== 'playing') return;
  sfx.play('ui');
  music.setPaused(true);
  captureStats();
  setScreen('paused');
}

function resume() {
  if (screen !== 'paused') return;
  sfx.unlock();
  music.unlock();
  music.setPaused(false);
  sfx.play('ui');
  setScreen('playing');
  lastTime = Date.now();
}

function retry() {
  if (result?.mode === 'range') startRange();
  else deploy(!!result?.training && result.outcome !== 'extract');
}

function handleUiTap(id: string) {
  sfx.unlock();
  music.unlock();
  if (id === 'help') { setScreen('help'); sfx.play('ui'); return; }
  if (id === 'closehelp') { setScreen('menu'); sfx.play('ui'); return; }
  if (screen === 'help') return;
  sfx.play('ui');
  if (id === 'mute') {
    commit({ ...save, muted: !save.muted });
    sfx.setMuted(save.muted);
    music.setMuted(save.muted);
    return;
  }
  if (id.startsWith('kit:')) {
    const l = LOADOUTS.find((x) => x.id === id.slice(4));
    if (l && l.cost <= save.stash) commit({ ...save, kit: l.id });
    return;
  }
  if (id.startsWith('map:')) {
    const m = id.slice(4) as RaidMapId;
    if (getRaidMap(m).requiredExtracts <= save.extracts) mapId = m;
    setScreen('menu');
    return;
  }
  switch (id) {
    case 'deploy': deploy(false); break;
    case 'training': deploy(true); break;
    case 'maps': setScreen('maps'); break;
    case 'back': setScreen('menu'); break;
    case 'resume': resume(); break;
    case 'restart': deploy(false); break;
    case 'quit': toMenu(); break;
    case 'retry': retry(); break;
    case 'menu': toMenu(); break;
  }
}

wx.onTouchStart((e) => {
  if (screen === 'playing') return;
  const t = e.changedTouches[e.changedTouches.length - 1];
  if (!t) return;
  const id = hitUi(hits, t.clientX, t.clientY);
  if (id) handleUiTap(id);
});

wx.onShow(() => { lastTime = Date.now(); if (screen === 'playing') pause(); });
wx.onHide(() => { if (screen === 'playing') pause(); });

sfx.setMuted(save.muted);
music.setMuted(save.muted);

function resize() {
  renderer.resize(W, H, game);
  if (!worldFailed) world.resize(W, H);
  input.setSize(W, H);
}
resize();
setStage('renderer');
// 首帧前先把当前阶段画上屏；真机若卡在首帧之前，截图即可定位。
if (diagDirty) { drawDiagOnHud(); presentHud(); }

// ---- 主循环 ----
// 关键：rAF 只放在 finally 里调度。循环体内任何一行抛异常都不会再让循环
// 永久停摆（这正是审核方看到的「加载卡住」根因）；worldFailed 分支的
// return 也仍然会先执行 finally，因此不会绕过下一帧调度。
function loop() {
  try {
    // 已捕获致命错误：跳过玩法渲染，只维持诊断画面。错误只绘制一次，
    // HUD canvas 不再被 renderOverlay 清掉，因此持续保留在屏幕上。
    if (fatalText) {
      if (diagDirty) { drawDiagOnHud(); diagDirty = false; }
      presentHud();
      return;
    }

    const now = Date.now();
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (dt > 0.25) dt = 0.25;
    if (dt <= 0) dt = 0.001;
    const step = Math.min(dt, 1 / 30);

    const p = game.player;
    input.hasHealing = p.bandages + p.medkits > 0;
    const carried = Object.values(p.throwables);
    input.hasGrenade = carried.some((n) => n > 0);
    input.hasThrowableNext = carried.filter((n) => n > 0).length > 1;
    input.hasSecondWeapon = p.weapons.every(Boolean);
    input.dropLowestEnabled = p.backpack.length > 0;
    input.bagOpen = screen === 'playing' && game.bagOpen && !p.dead && !game.ended;
    input.vehicleControls = game.activeVehicle
      ? (game.drivingSidearm ? 'sidearm' : VEHICLES[game.activeVehicle.kind].movement === 'air' ? 'air' : 'ground')
      : null;

    if (screen === 'playing') game.update(step);
    else if (screen === 'menu' || screen === 'maps' || screen === 'help') game.updateDemo(step);
    else game.updateIdle(step);

    // 场景驱动 BGM（运行时合成，无 mp3 资源依赖）
    music.update(dt);
    if (screen === 'playing' || screen === 'result') {
      const live = game.enemies.filter((e2) => !e2.dead && e2.state !== 'idle' && e2.state !== 'search');
      if (live.some((e2) => Math.hypot(e2.x - p.x, e2.y - p.y) < 1100 && (e2.canSee || e2.alertT > 0))) musicCombatHold = 3.2;
      else musicCombatHold = Math.max(0, musicCombatHold - dt);
      const extracting = (!!game.exZone && game.exProg > 0) || (game.ended && game.outcome === 'extract');
      const bossType = game.boss && !game.boss.dead ? game.boss.type : null;
      music.play(trackFor(game.mode, game.mapId, bossType, musicCombatHold > 0, extracting));
    } else if (screen === 'menu' || screen === 'maps' || screen === 'help') {
      music.play('menu');
    }

    if (worldFailed) {
      // WebGL 不可用的降级画面：仍可读提示，不白屏
      const ctx = renderer.ctx;
      ctx.setTransform(renderer.dpr, 0, 0, renderer.dpr, 0, 0);
      ctx.fillStyle = '#0d0f12';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffd43b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `700 ${Math.round(Math.min(W, H) * 0.06)}px "PingFang SC", sans-serif`;
      ctx.fillText('鸭鸭鸭行动 3D', W / 2, H / 2 - 30);
      ctx.fillStyle = '#f2efe6';
      ctx.font = `400 ${Math.round(Math.min(W, H) * 0.035)}px "PingFang SC", sans-serif`;
      ctx.fillText('当前微信版本不支持 WebGL2，无法启动 3D 画面。', W / 2, H / 2 + 10);
      ctx.fillText('请升级微信后重试。', W / 2, H / 2 + 50);
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      // 把阶段与可能的错误一起画上，并推到上屏 canvas（原来只画离屏，用户其实看不到）
      if (diagDirty) { drawDiagOnHud(); diagDirty = false; }
      presentHud();
      return; // finally 仍会调度下一帧
    }

    // 3D 世界 → 2D HUD → 菜单/结算面板 → HUD 纹理合成上屏
    if (!firstFramePassed) setStage('firstFrame');
    world.render(game);
    const overlayMode = screen === 'playing' ? 'playing'
      : screen === 'result' ? 'gameover'
        : screen === 'paused' ? 'paused' : 'menu';
    renderer.renderOverlay(game, input, overlayMode, dt, project);
    hits = drawUi(renderer.ctx, W, H, { screen, save, kit: save.kit, mapId, result, rank, stats });

    // 诊断文字覆盖在正常 HUD 上一起合成；进入稳定态后不再画阶段字
    if (diagDirty) { drawDiagOnHud(); diagDirty = false; }
    presentHud();
    if (!firstFramePassed) {
      firstFramePassed = true;
      stage = 'running';
      diagDirty = false;
    }
  } catch (err) {
    recordError('[loop]', err);
    try { drawDiagOnHud(); diagDirty = false; } catch { /* noop */ }
    try { presentHud(); } catch { /* noop */ }
  } finally {
    requestAnimationFrame(loop);
  }
}

requestAnimationFrame(loop);
