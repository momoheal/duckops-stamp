/**
 * 截图：战区页正面 + 翻转背面（任意视口）。
 * 用法: DUCK_VIEW=390x844 node scripts/shot-zone-pair.mjs <outDir> [url]
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const outDir = process.argv[2] || '.tmp/zone-pair';
const url = process.argv[3] || 'http://localhost:5177/';
const [W, H] = (process.env.DUCK_VIEW || '944x384').split('x').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await mkdir(outDir, { recursive: true });
const profile = await mkdtemp(resolve(tmpdir(), 'duck-shot-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, '--no-first-run', '--disable-extensions', '--mute-audio',
  '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

let port;
for (let i = 0; i < 300 && !port; i++) {
  try { port = Number((await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
  if (!port) await sleep(150);
}
if (!port) { console.error('no devtools port'); process.exit(1); }
let target;
for (let i = 0; i < 100 && !target; i++) {
  try { target = (await (await fetch(`http://localhost:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  if (!target) await sleep(150);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
const send = (method, params = {}) => new Promise((res) => {
  const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(resolve(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const locale = process.env.DUCK_LOCALE === 'en' ? 'en' : 'zh';
await send('Page.navigate', { url });
await sleep(1200);
await evaluate(`localStorage.setItem('duckops3d-locale', ${JSON.stringify(locale)})`).catch(() => {});
await send('Page.reload', { ignoreCache: false });
for (let i = 0; i < 80; i++) {
  if (await evaluate(`[...document.querySelectorAll('.lobby-home-actions .lobby-button')].some(x => /正式行动|Full Raid/.test(x.textContent))`)) break;
  await sleep(500);
}
await sleep(1200);

console.log('home buttons:', JSON.stringify(await evaluate(`[...document.querySelectorAll('.lobby-home-actions .lobby-button')].map(b => b.textContent.trim())`)));
const step1 = await evaluate(`(() => { const b = [...document.querySelectorAll('.lobby-home-actions .lobby-button')].find(x => /正式行动|Full Raid/.test(x.textContent)); if (!b) return 'no button'; b.click(); return 'clicked'; })()`);
console.log('click raid:', step1);
await sleep(2200);
console.log('stage:', await evaluate(`document.querySelector('.lobby')?.getAttribute('data-stage')`));
await evaluate(`document.querySelector('.lobby-step-actions .lobby-primary')?.click()`);
await sleep(2200);
console.log('stage2:', await evaluate(`document.querySelector('.lobby')?.getAttribute('data-stage')`));
await evaluate(`document.querySelector('.lobby-step-actions .lobby-primary')?.click()`);
await sleep(3000);
console.log('stage3:', await evaluate(`document.querySelector('.lobby')?.getAttribute('data-stage')`));
await shot(`${W}x${H}-zone-front.png`);

await evaluate(`document.querySelector('.war-table-chart .pl-flip-toggle')?.click()`);
await sleep(900);
await shot(`${W}x${H}-zone-back.png`);

const metrics = await evaluate(`(() => {
  const b = document.querySelector('.war-table-chart .pl-flip-back');
  const c = document.querySelector('.war-table-chart');
  return {
    back: b ? { h: b.clientHeight, scroll: b.scrollHeight, over: b.scrollHeight - b.clientHeight } : null,
    card: c ? { h: c.clientHeight, scroll: c.scrollHeight } : null,
    pageOverflow: document.documentElement.scrollHeight - document.documentElement.clientHeight,
  };
})()`);
console.log(JSON.stringify(metrics));
ws.close();
chrome.kill();
process.exit(0);
