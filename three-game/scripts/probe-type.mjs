/**
 * 计算样式探针：检查关键元素的 font-family / font-weight 实际生效值，
 * 以及是否发生合成粗体（synthetic bold）。
 * 用法: node scripts/probe-type.mjs [url]
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const url = process.argv[2] || 'http://localhost:5177/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-type-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1200,700', '--no-first-run', '--disable-extensions', '--mute-audio',
  '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

let port;
for (let i = 0; i < 300 && !port; i++) {
  try { port = Number((await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
  if (!port) await sleep(150);
}
let target;
for (let i = 0; i < 100 && !target; i++) {
  try { target = (await (await fetch(`http://localhost:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  if (!target) await sleep(150);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pend.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };

await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url });
for (let i = 0; i < 60; i++) { const n = await ev(`document.querySelectorAll('button').length`); if (n > 0) break; await sleep(500); }
await sleep(1200);

await ev(`document.querySelector('.lobby-settings-trigger')?.click()`);
await sleep(1400);

const out = await ev(`(() => {
  const pick = (sel) => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const cs = getComputedStyle(e);
    return { sel, text: (e.textContent || '').trim().slice(0, 16), family: cs.fontFamily, weight: cs.fontWeight, size: cs.fontSize };
  };
  return [
    pick('.settings-volume > label'),
    pick('.settings-volume output'),
    pick('.settings-links .lobby-button'),
    pick('.settings-switches label'),
    pick('.lobby-dialog-heading h2'),
    pick('.settings-links .settings-language'),
    pick('.lobby-button.lobby-primary'),
  ].filter(Boolean);
})()`);
console.log(JSON.stringify(out, null, 1));
ws.close(); chrome.kill(); process.exit(0);
