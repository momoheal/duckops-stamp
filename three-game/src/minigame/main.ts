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

const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
const W = info.windowWidth;
const H = info.windowHeight;

const glCanvas = wx.createCanvas(); // 上屏：WebGL
const hudCanvas = wx.createCanvas(); // 离屏：2D HUD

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
try {
  world = new WorldRenderer3D(glCanvas);
} catch (err) {
  // 旧版 iOS 微信不支持 WebGL2（Three.js r187 硬依赖）→ 给出可读提示而非白屏
  console.error('WebGL init failed', err);
  worldFailed = true;
  world = null as unknown as WorldRenderer3D;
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

// ---- 主循环 ----
function loop() {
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
    ctx.font = `700 ${Math.round(Math.min(W, H) * 0.06)}px "PingFang SC", sans-serif`;
    ctx.fillText('鸭鸭鸭行动 3D', W / 2, H / 2 - 30);
    ctx.fillStyle = '#f2efe6';
    ctx.font = `400 ${Math.round(Math.min(W, H) * 0.035)}px "PingFang SC", sans-serif`;
    ctx.fillText('当前微信版本不支持 WebGL2，无法启动 3D 画面。', W / 2, H / 2 + 10);
    ctx.fillText('请升级微信后重试。', W / 2, H / 2 + 50);
    return;
  }

  // 3D 世界 → 2D HUD → 菜单/结算面板 → HUD 纹理合成上屏
  world.render(game);
  const overlayMode = screen === 'playing' ? 'playing'
    : screen === 'result' ? 'gameover'
      : screen === 'paused' ? 'paused' : 'menu';
  renderer.renderOverlay(game, input, overlayMode, dt, project);
  hits = drawUi(renderer.ctx, W, H, { screen, save, kit: save.kit, mapId, result, rank, stats });

  hudTexture.needsUpdate = true;
  if (glRenderer) {
    glRenderer.autoClear = false;
    glRenderer.render(hudScene, hudCamera);
    glRenderer.autoClear = true;
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
