/**
 * 全量字形覆盖探针：遍历页面所有可见按钮/标签/标题的文字，逐字检查
 * DuckOps Display（圆润子集）是否覆盖。缺字会导致回退系统黑体、一个词两种字体。
 * 用法: node scripts/probe-font-coverage.mjs [url]
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const url = process.argv[2] || 'http://localhost:5177/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-cov-'));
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
await sleep(1500);

const collect = `(async () => {
  const fams = ['DuckOps Display','DuckOps Text SC'];
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:-9999px;top:0;font-size:40px';
  document.body.appendChild(el);
  for (const f of fams) {
    const d = document.createElement('span');
    d.style.fontFamily = JSON.stringify(f);
    d.textContent = '设置总音量静音显示语言操作与规则本地排行榜隐私政策关闭';
    el.appendChild(d);
    try { await document.fonts.load('40px ' + JSON.stringify(f), d.textContent); } catch {}
  }
  await document.fonts.ready;
  return true;
})()`;
await ev(collect);
await sleep(800);

const scanOnce = `(() => {
  const sel = 'button, label, h1, h2, h3, h4, dt, dd, small, output, strong, b, p, li, span';
  const nodes = [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length > 0 && !e.closest('[inert]'));
  const texts = [...new Set(nodes.map(e => (e.textContent || '').trim()).filter(t => t && t.length <= 60))];
  const check = (t) => document.fonts.check('16px "DuckOps Display"', t);
  return { nodeCount: nodes.length, texts };
})()`;

const allTexts = new Set();
const push = (r) => { if (r && r.texts) r.texts.forEach(t => allTexts.add(t)); };

push(await ev(scanOnce));

// 设置弹窗
await ev(`document.querySelector('.lobby-settings-trigger')?.click()`); await sleep(1200);
push(await ev(scanOnce));
await ev(`[...document.querySelectorAll('dialog[open] button')].find(b => /关闭/.test(b.textContent))?.click()`); await sleep(900);

// 角色 -> 配装 -> 战区
await ev(`(() => { const b=[...document.querySelectorAll('.lobby-home-actions .lobby-button')].find(x=>/正式行动/.test(x.textContent))||document.querySelectorAll('.lobby-home-actions .lobby-button')[1]; b?.click(); })()`); await sleep(1500);
push(await ev(scanOnce));
await ev(`document.querySelector('.lobby-step-actions .lobby-primary')?.click()`); await sleep(1800);
push(await ev(scanOnce));
await ev(`document.querySelector('.lobby-step-actions .lobby-primary')?.click()`); await sleep(2200);
push(await ev(scanOnce));

// 背包 / 成就 / 博物馆
for (const t of ['背包','成就','武器博物馆']) {
  await ev(`(() => { const b=[...document.querySelectorAll('.lobby-tools button, .lobby-home-actions .lobby-button, button')].find(x=>x.textContent.trim()===${JSON.stringify(t)}); b?.click(); })()`);
  await sleep(1500);
  push(await ev(scanOnce));
  await ev(`[...document.querySelectorAll('dialog[open] button')].find(b => /关闭/.test(b.textContent))?.click()`); await sleep(900);
}

const texts = [...allTexts];
const res = await ev(`(() => {
  const texts = ${JSON.stringify(texts)};
  const check = (t) => document.fonts.check('16px "DuckOps Display"', t);
  const missingTexts = texts.filter(t => !check(t));
  const chars = [...new Set(texts.join(''))].filter(c => /[\u4e00-\u9fff]/.test(c));
  const missingChars = chars.filter(c => !check(c));
  return { textCount: texts.length, charTotal: chars.length, missingTexts, missingChars };
})()`);
console.log(JSON.stringify(res, null, 1));
ws.close(); chrome.kill(); process.exit(0);
