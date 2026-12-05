/**
 * 探针：战区页地图占比 + 翻转卡背面情报是否完整、是否溢出。
 * 用法: DUCK_VIEW=944x384 node scripts/probe-zone-intel.mjs [url]
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const url = process.argv[2] || 'http://localhost:5177/';
const [W, H] = (process.env.DUCK_VIEW || '944x384').split('x').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-probe-'));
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

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
for (let i = 0; i < 50; i++) {
  if (await evaluate(`document.querySelectorAll('.lobby button').length`)) break;
  await sleep(500);
}
await sleep(800);

const clickSel = async (selector) => evaluate(`(() => {
  const b = document.querySelector(${JSON.stringify(selector)});
  if (!b || b.disabled) return false; b.click(); return true; })()`);

await evaluate(`(() => {
  const btns = [...document.querySelectorAll('.lobby-home-actions .lobby-button')];
  const b = btns.find(x => /正式行动/.test(x.textContent)) || btns[1];
  if (!b) return false; b.click(); return true; })()`);
await sleep(1600);
await clickSel('.lobby-step-actions .lobby-primary');
await sleep(1600);
await clickSel('.lobby-step-actions .lobby-primary');
await sleep(2600);

const front = await evaluate(`(() => {
  const box = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
  const chart = box('.war-table-chart');
  const preview = box('.zone-map-preview');
  const board = document.querySelector('.zone-board-button');
  return {
    chart, preview,
    previewShare: chart && preview ? +(preview.w * preview.h / (chart.w * chart.h) * 100).toFixed(1) : null,
    cardScrollH: board?.scrollHeight, cardClientH: board?.clientHeight,
    cardText: board?.innerText.replace(/\\n/g, ' | '),
    cardOverflow: board ? board.scrollHeight - board.clientHeight : null,
    pageOverflow: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    stepOverflow: (() => { const b = document.querySelector('.lobby-step-body'); return b ? b.scrollHeight - b.clientHeight : null; })(),
    lootInCard: [...document.querySelectorAll('.zone-board-button')].some(b => /补给|保险箱|武器箱|日志|炉芯|金蛋|战利品|宝库/.test(b.innerText)),
  };
})()`);
console.log('FRONT', JSON.stringify(front, null, 1));

// 翻到背面
await evaluate(`document.querySelector('.war-table-chart .pl-flip-toggle')?.click()`);
await sleep(700);
const back = await evaluate(`(() => {
  const face = document.querySelector('.war-table-chart .pl-flip-back');
  if (!face) return null;
  const r = face.getBoundingClientRect();
  const rows = [...face.querySelectorAll('.zone-intel-list > div')].map((row) => {
    const rr = row.getBoundingClientRect();
    return { field: row.dataset.field, text: row.innerText.replace(/\\n/g, ': '), h: Math.round(rr.height), bottom: Math.round(rr.bottom) };
  });
  return {
    w: Math.round(r.width), h: Math.round(r.height),
    scrollH: face.scrollHeight, clientH: face.clientHeight,
    overflow: face.scrollHeight - face.clientHeight,
    rows,
    bossText: face.querySelector('.zone-boss-briefing')?.innerText.replace(/\\n/g, ' | ') ?? null,
    sectionOverflow: (() => { const c = document.querySelector('.war-table-chart'); return c ? c.scrollHeight - c.clientHeight : null; })(),
  };
})()`);
console.log('BACK', JSON.stringify(back, null, 1));

ws.close();
chrome.kill();
process.exit(0);
