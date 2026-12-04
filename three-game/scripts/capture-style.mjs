/**
 * Usage: node scripts/capture-style.mjs <outDir> [Vite URL] [mapId ...]
 * Drives the real 3D renderer in headless Chrome with a frozen simulation.
 * Produces hero / closeup / overview shots used to review an art-style pass.
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || resolve(root, 'docs/style-pass'));
const source = new URL(process.argv[3] || 'http://localhost:5174/');
const only = new Set(process.argv.slice(4));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-style-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--mute-audio', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', '--no-default-browser-check',
  '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

const errors = [];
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
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); bad(new Error('CDP timeout ' + method)); }, 60000);
    pending.set(n, { resolve: v => { clearTimeout(timer); ok(v); }, reject: e => { clearTimeout(timer); bad(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  const shots = [
    // 鸭鸭岛农场主视角（对应参考图的两栋红顶谷仓 + 小路 + 池塘）
    { id: 'island', name: '01-island-farm', view: [1420, 470, 1.55] },
    { id: 'island', name: '01b-island-barn', view: [1420, 330, 3.2] },
    { id: 'island', name: '01c-island-pond', view: [570, 400, 2.3] },
    { id: 'island', name: '02-island-wide', view: [2465, 700, .82] },
    { id: 'island', name: '03-island-yard', view: [640, 250, 3.1] },
    { id: 'island', name: '04-island-store', view: [2630, 330, 2.6] },
    { id: 'island', name: '05-island-station', view: [2500, 1060, 2.25] },
    { id: 'harbor', name: '06-harbor-wide', view: [929, 970, .72] },
    { id: 'foundry', name: '07-foundry-wide', view: [850, 390, .76] },
    { id: 'hatchery', name: '08-hatchery-wide', view: [1835, 775, .78] },
    { id: 'outpost', name: '09-outpost-wide', view: [1650, 1150, .78] },
    { id: 'airbase', name: '10-airbase-wide', view: [1740, 861, .78] },
    { id: 'mausoleum', name: '11-mausoleum-wide', view: [1700, 1190, .64] },
  ];
  const selected = shots.filter(s => !only.size || only.has(s.name) || only.has(s.id));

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
    window.captureMap = async ({ id, view, width, height }) => {
      seed = 1203;
      if (id === 'vehicleRange') game.startRange();
      else game.startRaid('assault', id === 'training', id);
      game.mode = 'demo';
      game.enemies.length = 0;
      Object.assign(game.cam, { x: view[0], y: view[1], zoom: view[2], sx: 0, sy: 0, kx: 0, ky: 0 });
      world.resize(width, height);
      const gl = world.gl.getContext();
      for (let i = 0; i < 5; i++) { world.render(game); gl.finish(); }
      const { calls, triangles } = world.gl.info.render;
      return { calls, triangles, png: canvas.toDataURL('image/png').split(',')[1] };
    };
  })()`);

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  for (const { id, name, view } of selected) {
    const { png, ...stats } = await evaluate(`captureMap(${JSON.stringify({ id, view, width: 1280, height: 720 })})`);
    await writeFile(resolve(out, `${name}.png`), Buffer.from(png, 'base64'));
    console.log(JSON.stringify({ id, name, ...stats }));
  }
  if (errors.length) {
    console.error('PAGE ERRORS:', errors.slice(0, 12));
    process.exitCode = 1;
  }
} finally {
  ws?.close();
  chrome.kill();
}
