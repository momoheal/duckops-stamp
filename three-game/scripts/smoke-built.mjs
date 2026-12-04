/** Usage: node scripts/smoke-built.mjs [URL] — smoke-test the built single-file HTML in Chrome. */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:8090/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-smoke-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--no-first-run', '--disable-extensions', '--mute-audio',
  '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', 'about:blank',
], { stdio: 'ignore', windowsHide: true });
const errors = [];
let ws;
try {
  let port;
  for (let i = 0; i < 300 && !port; i++) {
    try { port = Number((await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
    if (!port) await sleep(150);
  }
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
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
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
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  await sleep(4000);
  const state = await evaluate(`({
    ready: document.readyState,
    canvases: document.querySelectorAll('canvas').length,
    webgl: !!document.querySelector('canvas')?.getContext('webgl2'),
    width: document.querySelector('canvas')?.width || 0,
    height: document.querySelector('canvas')?.height || 0,
    fpsPanel: [...document.documentElement.children].some(n => n.tagName === 'DIV' && n !== document.body && n.textContent.includes('FPS')) ? 'visible' : 'absent',
    text: document.body.innerText.slice(0, 160),
  })`);
  console.log(JSON.stringify({ url, ...state, errors: errors.slice(0, 8) }));
} finally {
  ws?.close();
  chrome.kill();
}
