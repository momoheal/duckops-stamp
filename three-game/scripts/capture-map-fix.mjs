/**
 * Usage: node scripts/capture-map-fix.mjs <final|measure|cover-before|cover-after|interior-before|interior-after> [Vite URL]
 * Pass room names after the Vite URL to limit an interior capture.
 * Uses an isolated Chrome profile and the real 3D renderer. Simulation is frozen.
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stage = process.argv[2] || 'final';
const source = new URL(process.argv[3] || 'http://localhost:5174/');
const interior = stage === 'interior-before' || stage === 'interior-after';
const selectedRooms = new Set(process.argv.slice(4));
const out = resolve(root, 'docs/art-ui-pass/map-fix', interior ? 'interior' : '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-map-fix-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--mute-audio', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', '--no-default-browser-check', '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

const errors = [], warnings = [];
let ws;
try {
  await mkdir(out, { recursive: true });
  let port;
  for (let i = 0; i < 300 && !port; i++) {
    try { port = Number((await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
    if (!port) await sleep(150);
  }
  if (!port) throw new Error('Chrome DevToolsActivePort missing');
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch(`http://localhost:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(150);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); if (p) m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      const text = m.params.args.map(a => a.value ?? a.description).join(' ');
      (m.params.type === 'error' ? errors : warnings).push(text);
    }
  };
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); bad(new Error('CDP timeout ' + method)); }, 30000);
    pending.set(n, { resolve: v => { clearTimeout(timer); ok(v); }, reject: e => { clearTimeout(timer); bad(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  const views = {
    island: [2465, 700, .82],
    harbor: [929, 970, .72],
    foundry: [850, 390, .76],
    hatchery: [1835, 775, .78],
    outpost: [1650, 1150, .78],
    airbase: [1740, 861, .78],
    mausoleum: [1700, 1190, .64],
    vehicleRange: [1950, 1040, .78],
    training: [1040, 380, .78],
  };
  const maps = stage === 'measure' ? Object.keys(views) : stage.startsWith('cover-') ? ['airbase'] :
    ['island', 'harbor', 'mausoleum', 'airbase'];
  const rooms = [
    { id: 'island', name: 'warehouse', view: [2500, 1060, 2.25], player: [2500, 1060] },
    { id: 'island', name: 'loot-crates', view: [1425, 294, 2.4], player: [1440, 292] },
    { id: 'island', name: 'vending-store', view: [2628, 316, 2.9], player: [2645, 332] },
    { id: 'foundry', name: 'control-room', view: [1355, 735, 2.15], player: [1380, 760] },
    { id: 'hatchery', name: 'furniture', view: [900, 712, 2], player: [961, 580] },
    { id: 'harbor', name: 'canteen', view: [1545, 575, 2.25], player: [1500, 444] },
  ];
  // 窗户只开在南墙，这里按“屋顶完整”的实机视角取景；贩卖机则进屋取景（屋顶自动剖切）。
  const closeups = {
    barricade: [
      { id: 'airbase', name: 'barricade-air1', view: [1120, 748, 3.2] },
      { id: 'airbase', name: 'barricade-air2', view: [1580, 748, 3.2] },
      { id: 'outpost', name: 'barricade-outpost', view: [2110, 1362, 3.2] },
      { id: 'airbase', name: 'barricade-wide', view: [1330, 790, 1.3] },
    ],
    windows: [
      { id: 'island', name: 'win-store', view: [2630, 330, 2.6] },
      { id: 'island', name: 'win-barn', view: [1430, 300, 1.9] },
      { id: 'harbor', name: 'win-warehouse', view: [1215, 305, 2.6] },
      { id: 'foundry', name: 'win-control', view: [2130, 1145, 2.7] },
      { id: 'outpost', name: 'win-hangar', view: [880, 740, 1.9] },
      { id: 'airbase', name: 'win-hangar', view: [2160, 430, 1.9] },
    ],
    containers: [
      { id: 'harbor', name: 'duck-harbor-west', view: [540, 740, 3.1] },
      { id: 'harbor', name: 'duck-harbor-quay', view: [700, 240, 3.3] },
      { id: 'island', name: 'duck-island-yard', view: [640, 250, 3.1] },
      { id: 'outpost', name: 'duck-outpost-yard', view: [550, 760, 3.1] },
    ],
    vending: [
      { id: 'island', name: 'vend-store', view: [2640, 330, 2.7], player: [2680, 360] },
      { id: 'harbor', name: 'vend-shelter', view: [400, 655, 2.9], player: [400, 690] },
      { id: 'foundry', name: 'vend-control', view: [2130, 1140, 2.8], player: [2100, 1140] },
      { id: 'hatchery', name: 'vend-clutch', view: [1580, 600, 2.7], player: [1590, 600] },
      { id: 'outpost', name: 'vend-freezer', view: [950, 650, 2.4], player: [980, 700] },
      { id: 'airbase', name: 'vend-wing', view: [2210, 400, 2.5], player: [2220, 400] },
    ],
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: new URL('/package.json', source).href });
  for (let i = 0; i < 100; i++) {
    if (await evaluate('location.pathname === "/package.json" && document.readyState === "complete"')) break;
    await sleep(100);
  }
  await evaluate(`(async () => {
    document.body.replaceChildren();
    document.body.style.cssText = 'margin:0;overflow:hidden;background:#2a3026';
    const [{Game}, {Sfx}, {Input}, {WorldRenderer3D}] = await Promise.all([
      import('/src/game/game.ts'), import('/src/game/audio.ts'), import('/src/game/input.ts'), import('/src/game/render3d.ts'),
    ]);
    let seed = 1203;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    document.body.append(canvas);
    const game = new Game(new Sfx(), new Input(canvas));
    const world = new WorldRenderer3D(canvas);
    window.captureMap = async ({ id, view, width, height, measure, player }) => {
      seed = 1203;
      if (id === 'vehicleRange') game.startRange();
      else game.startRaid('assault', id === 'training', id);
      if (player) {
        // Match the normal roof cutaway while hiding the player in the survey shot.
        Object.assign(game.player, { x: player[0], y: player[1], dead: true });
        game.vehicles.length = 0;
        game.chick = undefined;
      } else {
        game.mode = 'demo';
      }
      game.enemies.length = 0;
      Object.assign(game.cam, { x: view[0], y: view[1], zoom: view[2], sx: 0, sy: 0, kx: 0, ky: 0 });
      world.resize(width, height);
      const gl = world.gl.getContext();
      for (let i = 0; i < 4; i++) { world.render(game); gl.finish(); }
      const times = [];
      if (measure) {
        for (let i = 0; i < 15; i++) {
          const start = performance.now();
          world.render(game);
          gl.finish();
          times.push(performance.now() - start);
        }
        times.sort((a, b) => a - b);
      }
      const { calls, triangles } = world.gl.info.render;
      return { calls, triangles, medianFrameMs: times[7], png: measure ? undefined : canvas.toDataURL('image/png').split(',')[1] };
    };
  })()`);
  for (const [width, height] of stage === 'final' || interior || closeups[stage] ? [[1280, 720], [844, 390]] : [[1280, 720]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const scenes = closeups[stage] || (interior ? rooms.filter(room => !selectedRooms.size || selectedRooms.has(room.name)) : maps.map(id => ({
      id, name: stage.startsWith('cover-') ? stage : id,
      view: stage.startsWith('cover-') ? [1540, 933, 1.18] : views[id],
    })));
    for (const { id, name, view: camera, player } of scenes) {
      const view = [...camera];
      if (height === 390) view[2] *= .7;
      const { png, ...stats } = await evaluate(`captureMap(${JSON.stringify({ id, view, width, height, measure: stage === 'measure', player })})`);
      if (png) {
        const prefix = interior ? stage.slice('interior-'.length) + '-' : '';
        await writeFile(resolve(out, `${prefix}${width}x${height}-${name}.png`), Buffer.from(png, 'base64'));
      }
      console.log(JSON.stringify({ id, name, width, height, ...stats }));
    }
  }
  if (errors.length) {
    console.error(errors);
    process.exitCode = 1;
  }
} finally {
  ws?.close();
  chrome.kill();
}
