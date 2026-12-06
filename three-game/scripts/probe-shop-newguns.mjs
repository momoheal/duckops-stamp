// Verify the newly added guns are pinned to the first shop page with a "新" badge.
import { spawn } from 'node:child_process';
import { readFile, mkdtemp } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = await mkdtemp(resolve(process.env.TEMP || '/tmp', 'duck-shop-probe-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--no-first-run', '--disable-extensions', '--mute-audio',
  '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', '--no-default-browser-check',
  '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
let failed = false;
try {
  let port;
  for (let i = 0; i < 300 && !port; i++) {
    try { port = Number((await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
    if (!port) await sleep(150);
  }
  if (!port) throw new Error('DevToolsActivePort missing');
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch(`http://localhost:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(150);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0; const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((ok, bad) => { const n = ++id; pending.set(n, { resolve: ok, reject: bad }); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 200; i++) { if (await evaluate(expression)) return; await sleep(200); } throw new Error('timeout: ' + label); };
  const click = async expression => { const ok = await evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(b=>!b.disabled&&(${expression})); if(!b)return false; b.click(); return true; })()`); if (!ok) throw new Error('button not found: ' + expression); await sleep(350); };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://localhost:5177/' });
  await waitFor("!!document.querySelector('.lobby')", 'lobby');
  await sleep(600);
  await click("b.textContent.includes('背包')");
  await waitFor("!!document.querySelector('dialog[open] .shop-browser') === false && !!document.querySelector('dialog[open]')", 'warehouse dialog');
  await click("b.textContent.trim() === '商店'");
  await waitFor("!!document.querySelector('.shop-product-list')", 'shop page');
  await sleep(400);
  const result = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.shop-product-list .shop-product')].map(b => ({
      name: b.querySelector('strong')?.textContent?.trim() ?? '',
      badge: !!b.querySelector('.shop-new-tag'),
      badgeText: b.querySelector('.shop-new-tag')?.textContent?.trim() ?? '',
    }));
    return { rows, page: document.querySelector('.pl-page-controls')?.textContent?.trim() ?? '' };
  })()`);
  console.log('=== 商店第一页商品 ===');
  result.rows.forEach((r, i) => console.log(`  ${i + 1}. ${r.name}${r.badge ? '  [角标:' + r.badgeText + ']' : ''}`));
  const names = result.rows.map(r => r.name.replace(/新$/, '').trim());
  const newGuns = ['Glock 星火手枪', '马格南 烈日左轮', 'AUG 磐石突击', 'FAMAS 疾风突击', 'QBZ95 无托突击'];
  const checks = [
    ['第一页含 Glock', names.includes('Glock 星火手枪')],
    ['第一页含 AUG', names.includes('AUG 磐石突击')],
    ['第一页含 FAMAS', names.includes('FAMAS 疾风突击')],
    ['新枪带角标', result.rows.filter(r => newGuns.includes(r.name)).every(r => r.badge && r.badgeText === '新')],
    ['前4项均为新枪', names.slice(0, 4).every(n => newGuns.includes(n))],
  ];
  console.log('=== 断言 ===');
  for (const [label, ok] of checks) { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed = true; }
} catch (e) {
  console.error('ERROR: ' + e.message);
  failed = true;
} finally {
  if (ws) ws.close();
  chrome.kill('SIGKILL');
}
process.exit(failed ? 1 : 0);
