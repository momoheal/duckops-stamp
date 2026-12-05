/**
 * 字体覆盖探针：检查 DuckOps Display（圆润子集）对候选字符串是否有字形。
 * 原理：document.fonts.check(family, text) 在字体缺少 text 中任一字符字形时返回 false。
 * 用法: node scripts/probe-fonts.mjs [url]
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const url = process.argv[2] || 'http://localhost:5177/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-font-'));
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
// 强制触发字体加载：用每个 family 渲染一段文字
await ev(`(async () => {
  const fams = ['DuckOps Display','DuckOps Text SC','DuckOps Numbers'];
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:-9999px;top:0;font-size:40px';
  document.body.appendChild(el);
  for (const f of fams) {
    const d = document.createElement('span');
    d.style.fontFamily = JSON.stringify(f);
    d.textContent = '设置总音量静音显示语言操作与规则本地排行榜隐私政策关闭鸭鸭岛';
    el.appendChild(d);
    try { await document.fonts.load('40px ' + JSON.stringify(f), d.textContent); } catch {}
  }
  await document.fonts.ready;
  return true;
})()`);
await sleep(1200);
await sleep(1500);

const result = await ev(`(async () => {
  await document.fonts.ready;
  const loaded = [...document.fonts].map(f => f.family + '/' + f.status);
  const check = (txt) => document.fonts.check('16px "DuckOps Display"', txt);
  const samples = [
    // 设置面板
    '设置','总音量','静音','显示 FPS','语言','操作与规则','本地排行榜','隐私政策','关闭',
    // 大厅通用
    '角色','装备','战区','背包','返回','开始行动','下一步：选择战区','准备出击','新手行动','正式行动','靶场','成就','武器博物馆',
    // 标题/说明类
    '鸭鸭岛','农场与军事基地','查看首领介绍','查看武器属性','出击预算','可用余额','预算上限','推荐预算','战术标记','普通敌人','首领','候选撤离点',
    '主武器','护甲','携带补给','优先武器与投掷物','自定义配置','使用自定义配置','零装备出击','载具站','可驾驶点位',
    // 可能缺字的
    '毛绒','毡布','缝线','软乎乎','咕噜咕噜','喵','纯音','灵敏度','震动','画面质量','重置进度',
  ];
  const missing = samples.filter(s => !check(s));
  // 额外：逐字找缺口
  const allChars = [...new Set(samples.join(''))];
  const missingChars = allChars.filter(c => !check(c));
  return { loaded, samples: samples.length, missing, missingChars };
})()`);
console.log(JSON.stringify(result, null, 1));
ws.close(); chrome.kill(); process.exit(0);
