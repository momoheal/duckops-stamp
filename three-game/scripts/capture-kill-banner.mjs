/**
 * 击杀大横幅的可复现截图。
 * 用法：node scripts/capture-kill-banner.mjs <阶段目录名> [源地址]
 * 需要先起 dev server：npm run dev（默认 http://localhost:5174/）
 * 逻辑冻结后手工注入 killBanner 状态，渲染照常，所以每张都是可复现的定帧。
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stage = process.argv[2] || 'banner';
const source = process.argv[3] || 'http://localhost:5174/';
const out = resolve(root, 'docs/art-ui-pass/char-boss', stage);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-banner-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--mute-audio', '--force-device-scale-factor=1', '--no-default-browser-check', '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

const errors = [], shots = [];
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
  };
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); bad(new Error('CDP timeout ' + method)); }, 30000);
    pending.set(n, { resolve: v => { clearTimeout(timer); ok(v); }, reject: e => { clearTimeout(timer); bad(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, label) => {
    for (let i = 0; i < 200; i++) { if (await evaluate(expression)) return; await sleep(150); }
    throw new Error('Timed out: ' + label);
  };
  const click = async text => {
    const ok = await evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(b=>!b.disabled&&b.textContent.includes(${JSON.stringify(text)})); if(!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error('Button missing: ' + text);
    await sleep(600);
  };
  const snap = async (name, w, h, note) => {
    await sleep(650);
    const file = `${w}x${h}-${name}.png`;
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(out, file), Buffer.from(image.data, 'base64'));
    shots.push({ file, note, viewport: [w, h] });
    console.log('shot', file);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    let seed=1203; Math.random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    localStorage.setItem('duckops3d.save.v1', JSON.stringify({stash:350000,kit:'assault',characterId:'duck',muted:true,raids:7,extracts:0,bestValue:0,firstRun:false,trainingCompleted:true,debugMode:false,scores:[],warehouse:{items:[],supplies:{bandages:6,medkits:3,throwables:{grenade:4}},selected:{}},upgrades:{capacity:0,rollCd:0,speed:0}}));
  ` });

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: source });
  await waitFor(`!!window.__duck && !document.querySelector('.game-loading') && [...document.querySelectorAll('button')].some(b=>b.textContent.includes('准备出击'))`, 'menu');
  await sleep(800);
  await click('准备出击');
  await click('下一步');
  await click('下一步');
  await click('开始行动');
  await waitFor(`window.__duck?.mode==='raid' && !document.querySelector('.deploy-loading')`, 'raid');
  await waitFor(`window.__duck.t > 1.2`, 'running');

  // 冻结逻辑：只保留渲染，所以注入的状态不会自己衰减。
  await evaluate(`(() => { const g=window.__duck; g.update=()=>{}; g.banner=null; g.msgs.length=0;
    g.cam.trauma=0; g.cam.sx=0; g.cam.sy=0; g.cam.kx=0; g.cam.ky=0; g.cam.punch=0;
    const p=g.player; p.x=1500; p.y=1500; p.vx=0; p.vy=0; p.walk=0; p.kick=0; p.flash=0; p.hurtT=0; p.rollT=0;
    g.cam.x=p.x; g.cam.y=p.y; return true; })()`);

  const put = (patch) => evaluate(`(() => { const g=window.__duck;
    g.banner=${patch.banner ? JSON.stringify(patch.banner) : 'null'};
    g.msgs.length=0; ${patch.msgs ? `for(const m of ${JSON.stringify(patch.msgs)}) g.msgs.push({...m});` : ''}
    g.exZone=${patch.exZone ? JSON.stringify(patch.exZone) : 'null'}; g.exProg=0;
    g.killBanner=${patch.kill ? JSON.stringify({ t: 0.3, ...patch.kill }) : 'null'};
    ${patch.boss ? `(() => { const b=g.enemies.find(e=>e.def?.boss); if(b){ b.hp=b.maxHp*.62; b.armor=b.armorMax*.4; b.dead=false; b.vis=1; b.visA=1; g.boss=b; g.enemies=g.enemies.filter(x=>x===b||!x.def?.boss); } })();` : ''}
    return true; })()`);

  for (const [w, h] of [[1280, 720], [844, 390]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(500);

    // 1. 三杀：无系统横幅、无撤离环、干净画面
    await put({ kill: { kind: 'streak', text: '三杀', sub: '', points: 450, dur: 1.75 } });
    await snap('streak', w, h, '三杀大横幅：干净战场');

    // 2. 一雷 3 杀：价值最高的多杀类型
    await put({ kill: { kind: 'source', text: '一雷 3 杀', sub: '', points: 450, dur: 1.75 } });
    await snap('grenade', w, h, '一雷 3 杀大横幅');

    // 3. 首领击倒：金色档，带首领名
    await put({ boss: true, kill: { kind: 'boss', text: '首领击倒', sub: '鹅老大', points: 6000, dur: 2.2 } });
    await snap('boss', w, h, '首领击倒大横幅（首领血条仍在顶部）');

    // 4. 顶部已有两条战报：验证不撞消息流
    await put({
      msgs: [{ text: '击杀 鸭匪  +120', color: '#ffd23f', t: 0.4 }, { text: '击杀 鸭匪  +120', color: '#ffd23f', t: 0.2 }],
      kill: { kind: 'streak', text: '四杀', sub: '', points: 600, dur: 1.75 },
    });
    await snap('with-msgs', w, h, '顶部战报两条 + 大横幅：验证避让');

    // 5. 撤离进行中：撤离环占 H*0.24，验证大横幅下移不撞环
    await put({
      exZone: { id: 'ex', name: '撤离点', x: 1500, y: 1500, r: 120 },
      kill: { kind: 'streak', text: '五杀', sub: '', points: 750, dur: 1.75 },
    });
    await snap('with-extract', w, h, '撤离环显示中 + 大横幅：验证下移避让');

    // 6. 系统横幅同时出现：应降级为顶部小条，不抢中心
    await put({
      banner: { text: '鹅老大 · 第二阶段', sub: '它开始拼命了', color: '#ff8a5c', t: 0.5, dur: 2.4 },
      kill: { kind: 'streak', text: '三杀', sub: '', points: 450, dur: 1.75 },
    });
    await snap('system-banner', w, h, '系统横幅存在：大横幅应让位');

    await put({ kill: null, banner: null, msgs: [] });
  }

  await writeFile(resolve(out, 'manifest.json'), JSON.stringify({ capturedAt: new Date().toISOString(), stage, source, shots, errors }, null, 2));
  console.log('errors', JSON.stringify(errors));
} finally {
  try { ws?.close(); } catch {}
  try { chrome.kill(); } catch {}
}
