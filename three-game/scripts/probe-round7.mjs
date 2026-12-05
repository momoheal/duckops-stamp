/**
 * 独立读取浏览器布局。DUCK_VIEW=944x361 时检查矮横屏配装页。
 * 用法: node scripts/probe-round7.mjs [url]
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const url = process.argv[2] || 'http://localhost:5177/';
const [W, H] = (process.env.DUCK_VIEW || '944x384').split('x').map(Number);
const shortEquipment = W === 944 && H === 361;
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
if (shortEquipment) {
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const fixture = {
    trainingCompleted: true, extracts: 12, stash: 110821700,
    kit: process.env.DUCK_EQUIPMENT_KIT || 'budget-balanced-3',
    warehouse: { items: ['w_rifle', 'armor2'].map(id => ({ id, count: 2, tuned: false })),
      selected: { weapon: { id: 'w_rifle', tuned: false }, armor: { id: 'armor2', tuned: false } } },
  };
  await send('Page.addScriptToEvaluateOnNewDocument', { source:
    `localStorage.setItem('duckops3d.save.v1', ${JSON.stringify(JSON.stringify(fixture))})` });
}
await send('Page.navigate', { url });
// 等首页按钮真正出现，最多 25 秒（加载 3D 资源较慢）
let bootWait = 0;
for (; bootWait < 50; bootWait++) {
  const n = await evaluate(`document.querySelectorAll('.lobby button').length`);
  if (n > 0) break;
  await sleep(500);
}
await sleep(800);

const clickSel = async (selector) => evaluate(`(() => {
  const b = document.querySelector(${JSON.stringify(selector)});
  if (!b || b.disabled) return false; b.click(); return true; })()`);

const ready = await evaluate(`(() => {
  const b = [...document.querySelectorAll('button')].find(b => /开始|出击|行动|战区|装备/.test(b.textContent));
  return { body: !!document.body, buttons: document.querySelectorAll('button').length, title: document.title };
})()`);
console.log('BOOT', JSON.stringify(ready));

// 首页 -> 正式行动 -> 角色 -> 配装 -> 战区
console.log('into role:', await evaluate(`(() => {
  const btns = [...document.querySelectorAll('.lobby-home-actions .lobby-button')];
  const b = ${shortEquipment} ? btns[0] : btns.find(x => /正式行动/.test(x.textContent)) || btns[1];
  if (!b) return false; b.click(); return true; })()`));
await sleep(1800);
console.log('into kit:', await clickSel('.lobby-step-actions .lobby-primary'));
await sleep(2000);

if (shortEquipment) {
  await evaluate('document.fonts.ready.then(() => true)');
  const layout = await evaluate(`(() => {
    const q = selector => document.querySelector(selector);
    const box = selector => q(selector).getBoundingClientRect().toJSON();
    const scroll = selector => {
      const { scrollHeight, clientHeight, scrollWidth, clientWidth } = q(selector);
      return { scrollHeight, clientHeight, delta: scrollHeight - clientHeight, scrollWidth, clientWidth,
        horizontalDelta: scrollWidth - clientWidth };
    };
    const text = element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return { text: element.textContent, clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth, lines: Array.from(range.getClientRects(), r => r.toJSON()) };
    };
    const title = q('.kit-inspection .pl-flip-front h3');
    const category = q('.kit-inspection .pl-flip-front .kit-specialty');
    const stage = box('.kit-weapon-stage');
    const toggle = box('.kit-inspection .pl-flip-toggle');
    const notes = q('.budget-notes');
    const knob = box('.thermal-knob');
    const well = box('.thermal-knob-well');
    const scroller = box('.kit-options-scroll');
    const panels = ['.kit-styles', '.doctrine-intel', '.kit-custom'].map(box);
    const center = { x: knob.left + knob.width / 2, y: knob.top + knob.height / 2 };
    const hit = !!document.elementFromPoint(center.x, center.y)?.closest('.thermal-knob');
    return {
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      title: text(title), category: text(category), stage, toggle,
      scroller, panels, scrollerScroll: scroll('.kit-options-scroll'),
      barDisplay: getComputedStyle(q('.kit-options-scrollbar')).display,
      notes: { ...text(notes), items: Array.from(notes.children, text), wrap: getComputedStyle(notes).flexWrap },
      knob: { ...knob, center, hit, visualWidth: well.width, value: Number(q('.thermal-knob').getAttribute('aria-valuenow')) },
      step: scroll('.lobby-step-body'), page: scroll('html'),
    };
  })()`);
  const { title, category, stage, toggle, knob, notes, scroller, panels } = layout;
  const { x, y } = knob.center;
  const radius = Math.min(knob.width, knob.height) / 3;
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + radius, y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + radius }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const knobAfter = await evaluate("Number(document.querySelector('.thermal-knob').getAttribute('aria-valuenow'))");
  const checks = {
    title: title.lines.length === 1 && category.lines.length === 1 &&
      title.lines[0].bottom <= category.lines[0].top && category.lines[0].bottom < stage.top &&
      title.lines[0].right <= toggle.left && title.scrollWidth <= title.clientWidth,
    right: layout.scrollerScroll.delta === 0 && layout.scrollerScroll.horizontalDelta === 0 && layout.barDisplay === 'none' &&
      panels.every(panel => panel.top >= scroller.top && panel.bottom <= scroller.bottom),
    notes: notes.wrap === 'nowrap' && notes.scrollWidth <= notes.clientWidth &&
      notes.items.every(item => item.lines.length === 1 && item.lines[0].top === notes.items[0].lines[0].top),
    knob: Math.min(knob.width, knob.height, knob.visualWidth) >= 44 && knob.hit && knob.value !== knobAfter,
    page: [layout.page, layout.step].every(area => area.delta === 0 && area.horizontalDelta === 0),
  };
  console.log('EQUIPMENT_944x361', JSON.stringify({ ...layout, knobAfter, checks }, null, 2));
  ws.close();
  chrome.kill();
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
}

const equip = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const box = (e) => e ? e.getBoundingClientRect() : null;
  const card = q('.kit-inspection') || q('.kit-preview');
  const h3 = q('.kit-inspection h3') || q('.kit-preview h3');
  const stage = q('.kit-weapon-stage');
  const budget = q('.kit-budget-card');
  const rail = q('.kit-options-scrollbar');
  const opts = q('.kit-options');
  const cs = stage ? getComputedStyle(stage) : null;
  return {
    hasCard: !!card, hasTitle: !!h3,
    titleTop: h3 ? Math.round(box(h3).top) : null,
    cardTop: card ? Math.round(box(card).top) : null,
    stageH: stage ? Math.round(box(stage).height) : null,
    stageBottom: stage ? Math.round(box(stage).bottom) : null,
    budgetTop: budget ? Math.round(box(budget).top) : null,
    stageOverlap: stage && budget ? Math.round(box(stage).bottom - box(budget).top) : null,
    equipFeeCount: (document.body.innerText.match(/装备费/g) || []).length,
    railH: rail ? Math.round(box(rail).height) : null,
    optsH: opts ? Math.round(box(opts).height) : null,
    railRatio: rail && opts ? +(box(rail).height / box(opts).height).toFixed(2) : null,
    stageCompositing: cs ? { willChange: cs.willChange, backface: cs.backfaceVisibility, contain: cs.contain, mask: cs.maskImage } : null,
    pageScroll: { sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight },
  };
})()`);
console.log('EQUIP', JSON.stringify(equip, null, 1));

// 进入战区页
const toMap = await clickSel('.lobby-step-actions .lobby-primary');
console.log('enter map:', toMap);
await sleep(2500);

const map = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const qa = (s) => [...document.querySelectorAll(s)];
  const box = (e) => e ? e.getBoundingClientRect() : null;
  const vp = q('.zone-board-viewport');
  const list = q('.zone-board-list');
  const body = q('.lobby-step-body');
  const btns = qa('.zone-board-button');
  const vcs = vp ? getComputedStyle(vp) : null;
  const lcs = list ? getComputedStyle(list) : null;
  const visibleBtns = btns.filter((b) => { const r = box(b); return r && r.width > 10 && r.height > 10 && r.bottom > 0 && r.top < innerHeight; });
  return {
    buttonCount: btns.length,
    visibleCount: visibleBtns.length,
    listH: list ? Math.round(box(list).height) : null,
    listTransform: list ? getComputedStyle(list).transform : null,
    vpOpacity: vcs ? vcs.opacity : null,
    vpContain: vcs ? vcs.contain : null,
    vpMask: vcs ? vcs.maskImage : null,
    vpOverflow: vcs ? vcs.overflow : null,
    listPosition: lcs ? lcs.position : null,
    listWillChange: lcs ? lcs.willChange : null,
    listBackface: lcs ? lcs.backfaceVisibility : null,
    stepOverflow: body ? body.scrollHeight - body.clientHeight : null,
    pageOverflow: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    railH: q('.zone-scroll-rail') ? Math.round(box(q('.zone-scroll-rail')).height) : null,
  };
})()`);
console.log('MAP', JSON.stringify(map, null, 1));

// 拖拽测试：模拟滚轮后检查 offset 是否变化
const before = await evaluate(`document.querySelector('.zone-board-viewport')?.dataset.offset ?? null`);
await evaluate(`(() => {
  const vp = document.querySelector('.zone-board-viewport');
  if (!vp) return false;
  const ev = new WheelEvent('wheel', { deltaY: 260, bubbles: true, cancelable: true });
  vp.dispatchEvent(ev);
  return true;
})()`);
await sleep(80);
const mid = await evaluate(`document.querySelector('.zone-board-viewport')?.dataset.offset ?? null`);
await sleep(1600);
const after = await evaluate(`document.querySelector('.zone-board-viewport')?.dataset.offset ?? null`);
console.log('INERTIA', JSON.stringify({ before, mid, after }));

ws.close();
chrome.kill();
process.exit(0);
