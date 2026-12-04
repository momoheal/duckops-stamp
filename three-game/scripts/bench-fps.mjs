/**
 * Usage: node scripts/bench-fps.mjs [Vite URL]
 * Drives the real 3D renderer in headless Chrome and measures rAF frame times.
 * Reports both the local run and a 4x CPU-throttled run (mobile approximation).
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = new URL(process.argv[2] || 'http://localhost:5177/');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-bench-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--mute-audio', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', '--no-default-browser-check',
  '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

let ws;
try {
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
    { id: 'island', name: 'island-near', view: [1420, 470, 1.55] },
    { id: 'island', name: 'island-wide', view: [2465, 700, .82] },
    { id: 'mausoleum', name: 'mausoleum-wide', view: [1700, 1190, .64] },
  ];
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: new URL('/package.json', source).href });
  for (let i = 0; i < 100; i++) {
    if (await evaluate('location.pathname === "/package.json" && document.readyState === "complete"')) break;
    await sleep(100);
  }
  await evaluate(`(async () => {
    document.body.replaceChildren();
    document.body.style.cssText = 'margin:0;overflow:hidden';
    const [{Game}, {Sfx}, {Input}, {WorldRenderer3D}] = await Promise.all([
      import('/src/game/game.ts'), import('/src/game/audio.ts'), import('/src/game/input.ts'), import('/src/game/render3d.ts'),
    ]);
    let seed = 1203;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const game = new Game(new Sfx(), new Input(canvas));
    const world = new WorldRenderer3D(canvas);
    window.benchMap = async ({ id, view, seconds }) => {
      seed = 1203;
      game.startRaid('assault', false, id);
      game.mode = 'demo';
      game.enemies.length = 0;
      Object.assign(game.cam, { x: view[0], y: view[1], zoom: view[2], sx: 0, sy: 0, kx: 0, ky: 0 });
      world.resize(1280, 720);
      for (let i = 0; i < 8; i++) { world.render(game); world.gl.getContext().finish(); }
      return await new Promise(resolve => {
        const times = [];
        const start = performance.now();
        let last = start;
        const tick = now => {
          world.render(game);
          times.push(now - last);
          last = now;
          if (now - start < seconds * 1000) requestAnimationFrame(tick);
          else {
            const sorted = times.slice().sort((a, b) => a - b);
            resolve({
              frames: times.length,
              seconds: (now - start) / 1000,
              fps: +(times.length / ((now - start) / 1000)).toFixed(1),
              medianMs: +sorted[Math.floor(sorted.length / 2)].toFixed(1),
              p95Ms: +sorted[Math.floor(sorted.length * .95)].toFixed(1),
              triangles: world.gl.info.render.triangles,
              calls: world.gl.info.render.calls,
            });
          }
        };
        requestAnimationFrame(tick);
      });
    };
  })()`);

  for (const throttle of [1, 4]) {
    await send('Emulation.setCPUThrottlingRate', { rate: throttle });
    for (const { id, name, view } of shots) {
      const stats = await evaluate(`benchMap(${JSON.stringify({ id, view, seconds: 5 })})`);
      console.log(JSON.stringify({ throttle, name, ...stats }));
    }
  }
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
} finally {
  ws?.close();
  chrome.kill();
}
