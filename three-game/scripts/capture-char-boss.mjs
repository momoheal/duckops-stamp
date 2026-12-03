/**
 * 角色与 BOSS 表现力专项的可复现截图。
 * 用法：node scripts/capture-char-boss.mjs <阶段目录名> [源地址]
 * 独立 Chrome 配置、固定随机种子、只在浏览器内存里布置场景，不改存档和源码。
 * 每个场景冻结游戏逻辑（update 置空），渲染照常进行，所以姿态由布置的状态决定。
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stage = process.argv[2] || 'before';
const source = process.argv[3] || 'http://localhost:5174/';
const out = resolve(root, 'docs/art-ui-pass/char-boss', stage);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-char-boss-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--mute-audio', '--force-device-scale-factor=1', '--no-default-browser-check', '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

const errors = [], warnings = [], shots = [];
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
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      const text = m.params.args.map(a => a.value ?? a.description).join(' ');
      (m.params.type === 'error' ? errors : warnings).push(text);
    }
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
    const dbg = await evaluate(`({duck:!!window.__duck, loading:!!document.querySelector('.game-loading'), buttons:[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).slice(0,12)})`).catch(e=>String(e));
    throw new Error('Timed out: ' + label + ' ' + JSON.stringify(dbg));
  };
  const click = async text => {
    const ok = await evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(b=>!b.disabled&&b.textContent.includes(${JSON.stringify(text)})); if(!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error('Button missing: ' + text);
    await sleep(600);
  };
  /** 地面坐标 → 屏幕坐标（借用游戏自身的反投影求线性映射）。 */
  const screenOf = (expr) => evaluate(`(() => {
    const g=window.__duck, o=${expr}, cx=innerWidth/2, cy=innerHeight/2;
    const c=g.groundFromScreen(cx,cy), u=g.groundFromScreen(cx+1,cy+1);
    return [Math.round(cx+(o.x-c.x)/(u.x-c.x)), Math.round(cy+(o.y-c.y)/(u.y-c.y))];
  })()`);
  const snap = async (name, w, h, note, focus) => {
    await sleep(700);
    const file = `${w}x${h}-${name}.png`;
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(out, file), Buffer.from(image.data, 'base64'));
    const points = {};
    for (const [key, expr] of Object.entries(focus ?? {})) points[key] = await screenOf(expr);
    // 视野范围：屏幕中心到左右边缘、上下边缘对应的地面距离（世界单位），用来核对敌人视距是否在屏内。
    const state = await evaluate(`(() => { const g=window.__duck, cx=innerWidth/2, cy=innerHeight/2, c=g.groundFromScreen(cx,cy);
      const l=g.groundFromScreen(0,cy), t=g.groundFromScreen(cx,0);
      return {zoom:g.cam.zoom, base:g.cam.base, halfViewX:Math.round(Math.abs(c.x-l.x)), halfViewY:Math.round(Math.abs(c.y-t.y))}; })()`);
    shots.push({ file, note, viewport: [w, h], points, state });
    console.log('shot', file, JSON.stringify(points));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    let seed=1203; Math.random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    localStorage.setItem('duckops3d.save.v1', JSON.stringify({stash:350000,kit:'assault',characterId:'duck',muted:true,raids:7,extracts:0,bestValue:0,firstRun:false,trainingCompleted:true,debugMode:false,scores:[],warehouse:{items:[],supplies:{bandages:6,medkits:3,throwables:{grenade:4}},selected:{}},upgrades:{capacity:0,rollCd:0,speed:0}}));
  ` });

  for (const [w, h] of [[1280, 720], [844, 390]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: source });
    await waitFor(`!!window.__duck && !document.querySelector('.game-loading') && [...document.querySelectorAll('button')].some(b=>b.textContent.includes('准备出击'))`, 'menu');
    await sleep(800);
    await click('准备出击');
    await click('下一步');
    await click('下一步');
    await click('开始行动');
    await waitFor(`window.__duck?.mode==='raid' && !document.querySelector('.tactical-lobby') && !document.querySelector('.deploy-loading')`, 'raid');
    await waitFor(`window.__duck.t > 1.2`, 'raid running');

    if (process.env.PERF === '1') {
      // 帧率实测：冻结逻辑，在玩家周围同屏摆满角色（28 名杂兵/精英 + 2 只二阶段 BOSS，正在移动和开火），
      // 分别在不降速和 CPU 4 倍降速（模拟中低端手机）下统计 5 秒内的帧间隔。
      await evaluate(`(() => { const g=window.__duck, p=g.player; window.__realUpdate ??= g.update; g.update=()=>{};
        g.banner=null; p.x=1500; p.y=1500; g.cam.x=p.x; g.cam.y=p.y; p.kick=3;
        const types=['bandit','armored','shield','elite','lookout','hen','chicken'];
        for(let k=0;k<28;k++){ const a=k*0.224, d=150+(k%4)*90; const e=g.spawnEnemy(types[k%types.length],p.x+Math.cos(a)*d*1.3,p.y+Math.sin(a)*d*.8,'hunt');
          Object.assign(e,{vis:1,visA:1,canSee:true,vx:120*Math.cos(a+1),vy:120*Math.sin(a+1),walk:k,kick:k%3?0:3,aim:a+Math.PI}); }
        for(const [t,dx] of [['ironGuard',-260],['broodQueen',260]]){ const b=g.spawnEnemy(t,p.x+dx,p.y-180,'hunt'); Object.assign(b,{vis:1,visA:1,canSee:true,phase:1,skillPhase:1,aim:Math.PI/2}); }
        window.__perfFrames=(secs)=>new Promise(res=>{ const ts=[]; const t0=performance.now(); const tick=t=>{ ts.push(t); g.realT+=1/60; g.walkT=(g.walkT||0); for(const e of g.enemies){ if(!e.dead){ e.walk+=.15; } } p.walk+=.15;
          if(t-t0<secs*1000) requestAnimationFrame(tick); else { const d=ts.slice(1).map((v,i)=>v-ts[i]); d.sort((a,b)=>a-b);
            res({frames:d.length, avgMs:+(d.reduce((a,b)=>a+b,0)/d.length).toFixed(2), p95Ms:+d[Math.floor(d.length*.95)].toFixed(2), maxMs:+d[d.length-1].toFixed(2), fps:+(1000*d.length/(ts[ts.length-1]-ts[0])).toFixed(1)}); } };
          requestAnimationFrame(tick); });
        return g.enemies.filter(e=>!e.dead && Math.abs(e.x-p.x)<620 && Math.abs(e.y-p.y)<480).length; })()`).then(n => console.log('on-screen actors', n));
      await sleep(1500);
      const perf = {};
      perf.x1 = await evaluate('window.__perfFrames(5)');
      await send('Emulation.setCPUThrottlingRate', { rate: 4 });
      perf.x4 = await evaluate('window.__perfFrames(5)');
      await send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await snap('perf-crowd', w, h, '帧率实测场景：同屏 30 个角色', { player: 'window.__duck.player' });
      console.log('perf', JSON.stringify(perf));
      shots[shots.length - 1].perf = perf;
      break;
    }

    // 场景 1：玩家与 BOSS 对峙。玩家刚开火（后坐），BOSS 正被命中（受击闪白）。
    await evaluate(`(() => {
      const g=window.__duck, p=g.player, b=g.enemies.find(e=>e.def?.boss);
      window.__realUpdate ??= g.update;
      g.update=()=>{};
      g.banner=null; g.cam.trauma=0; g.cam.sx=0; g.cam.sy=0; g.cam.kx=0; g.cam.ky=0; g.cam.punch=0;
      b.x=1740; b.y=1326; p.x=b.x-200; p.y=b.y+80;
      g.enemies.forEach(e=>{ if(e!==b && Math.hypot(e.x-b.x,e.y-b.y)<700) e.dead=true; });
      g.cam.x=(p.x+b.x)/2; g.cam.y=(p.y+b.y)/2;
      p.aim=Math.atan2(b.y-p.y,b.x-p.x); p.vx=0; p.vy=0; p.walk=0; p.kick=4; p.flash=0; p.hurtT=0; p.rollT=0;
      b.aim=Math.atan2(p.y-b.y,p.x-b.x); b.state='hunt'; b.canSee=true; b.vis=1; b.visA=1; b.flash=.09; b.hurtT=2.5; b.walk=0;
      g.boss=b; return true; })()`);
    await snap('duel', w, h, '对峙：玩家开火后坐（kick=4），BOSS 受击（flash=0.09）', { player: 'window.__duck.player', boss: 'window.__duck.boss' });

    // 场景 2：玩家向右上奔跑并被击中；旁边一名鸭匪向玩家开火。
    await evaluate(`(() => {
      const g=window.__duck, p=g.player, b=g.boss;
      b.flash=0; b.hurtT=0;
      p.x=b.x-260; p.y=b.y+120; p.vx=190; p.vy=-60; p.walk=1.1; p.aim=-0.3; p.kick=0; p.flash=.08; p.hurtT=.3;
      const e=g.spawnEnemy('bandit', p.x+150, p.y+70, 'hunt'); e.aim=Math.atan2(p.y-e.y,p.x-e.x); e.vis=1; e.visA=1; e.canSee=true; e.kick=3; e.flash=0;
      window.__fixtureBandit=e;
      g.cam.x=p.x+60; g.cam.y=p.y; return true; })()`);
    await snap('run-hit', w, h, '奔跑中被击中（vx=190, flash=0.08），旁边鸭匪开火（kick=3）', { player: 'window.__duck.player', bandit: 'window.__fixtureBandit' });

    // 场景 3：翻滚中段。
    await evaluate(`(() => {
      const g=window.__duck, p=g.player;
      window.__fixtureBandit.dead=true;
      p.flash=0; p.hurtT=0; p.rollT=.18; p.rollDx=1; p.rollDy=0; p.vx=420; p.vy=0; p.walk=2; p.aim=0;
      g.cam.x=p.x; g.cam.y=p.y; return true; })()`);
    await snap('roll', w, h, '翻滚中段（rollT=0.18, vx=420）', { player: 'window.__duck.player' });

    // 场景 4：贴墙。玩家贴住一块矩形实体的左侧和下侧（按碰撞半径刚好接触），检查放大后的模型是否穿墙。
    await evaluate(`(() => {
      const g=window.__duck, p=g.player;
      const s=g.map.solids.filter(s=>s.t===0 && ['wall','castle_wall','sandbag','cargo','fence'].includes(s.kind) && s.w>=60 && !s.dead)
        .sort((a,b)=>Math.hypot(a.x+a.w/2-p.x,a.y+a.h/2-p.y)-Math.hypot(b.x+b.w/2-p.x,b.y+b.h/2-p.y))[0];
      if(!s) throw new Error('no wall-like solid for fixture');
      p.rollT=0; p.vx=0; p.vy=0; p.walk=0; p.kick=0; p.flash=0;
      // 玩家贴实体下侧（45° 俯视下最容易看出穿墙的一侧），朝上瞄准，背后就是墙面。
      p.x=s.x+s.w*.6; p.y=s.y+s.h+p.r; p.aim=-Math.PI/2;
      const e=g.spawnEnemy('bandit', 0, 0, 'hunt'); e.x=s.x-e.r; e.y=s.y+s.h*.5; e.aim=0; e.vis=1; e.visA=1; e.vx=0; e.vy=0; e.kick=0; e.flash=0;
      window.__fixtureWall={x:s.x,y:s.y,w:s.w,h:s.h,kind:s.kind}; window.__fixtureBandit=e;
      g.cam.x=(p.x+e.x)/2; g.cam.y=(p.y+e.y)/2; return true; })()`);
    await snap('wall', w, h, '贴墙：玩家贴实体左侧、鸭匪贴实体下侧（按碰撞半径接触）', { player: 'window.__duck.player', bandit: 'window.__fixtureBandit' });
    shots[shots.length-1].wall = await evaluate('window.__fixtureWall');

    if (process.env.HEROES === '1') {
      // M1 主角造型：静止站立、无受击、无开火，三只鸭子各拍两个朝向（面向镜头右下 / 背向左上）。
      await evaluate(`(() => { const g=window.__duck, p=g.player;
        window.__fixtureBandit && (window.__fixtureBandit.dead=true);
        for(const e of g.enemies) if(Math.hypot(e.x-1500,e.y-1450)<500) e.dead=true;
        window.__origCharacter ??= p.character; return true; })()`);
      for (const hero of ['duck', 'tank', 'scout']) {
        for (const [tag, aim] of [['front', .55], ['back', -2.45]]) {
          await evaluate(`(() => { const g=window.__duck, p=g.player;
            p.character={...window.__origCharacter, id:'${hero}'};
            p.x=1500; p.y=1450; p.vx=0; p.vy=0; p.walk=0; p.kick=0; p.flash=0; p.hurtT=0; p.rollT=0; p.aim=${aim};
            g.cam.x=p.x; g.cam.y=p.y; return true; })()`);
          await snap(`hero-${hero}-${tag}`, w, h, `主角 ${hero} 静止站立（无受击、无开火），aim=${aim}`, { player: 'window.__duck.player' });
        }
      }
      await evaluate(`(() => { const p=window.__duck.player; p.character=window.__origCharacter; return true; })()`);
    }
    if (process.env.CLOCK === '1') {
      // 车站钟：把玩家挪到车站站台，看钟是不是竖直朝站台、指针能不能认出来。
      const info = await evaluate(`(() => { const g=window.__duck, p=g.player;
        window.__realUpdate ??= g.update; g.update=()=>{};
        g.banner=null;
        for(const e of g.enemies) if(Math.hypot(e.x-1610,e.y-1960)<800) e.dead=true;
        p.x=1700; p.y=2035; p.vx=0; p.vy=0; p.walk=0; p.kick=0; p.flash=0; p.hurtT=0; p.rollT=0; p.aim=-Math.PI/2;
        if(typeof p.hp==='number'){ p.hp=p.maxHp??p.hp; }
        g.cam.x=1445; g.cam.y=2015; return {map:g.mapId, floors:(g.floors||[]).map(f=>f.name)}; })()`);
      console.log('clock map', JSON.stringify(info));
      await snap('station-clock', w, h, '车站站钟：竖直表盘朝站台，指针可见', {});
      await evaluate(`(() => { const g=window.__duck; g.cam.x=1610; g.cam.y=1880; return true; })()`);
      await snap('station-building', w, h, '车站建筑与站台：钟的位置关系', {});
    }
    if (process.env.BOSSES === '1') {
      // M2 BOSS 造型：静止站立、无受击、无开火；随后把三只 BOSS 切到二阶段，拍变身中段和变身后。
      const ageB = async secs => { for (let i = 0; i < Math.round(secs / .1); i++) { await evaluate('window.__duck.realT += .1'); await sleep(60); } };
      await evaluate(`(() => { const g=window.__duck, p=g.player;
        window.__fixtureBandit && (window.__fixtureBandit.dead=true);
        window.__bossAt=(type,phase)=>{
          for(const e of g.enemies) if(e.def?.boss || Math.hypot(e.x-1740,e.y-1500)<450) e.dead=true;
          const b=g.spawnEnemy(type,1740,1500,'hunt');
          Object.assign(b,{x:1740,y:1500,vis:1,visA:1,canSee:true,flash:0,hurtT:0,kick:0,vx:0,vy:0,walk:0,aim:.55,special:null,castSkill:null,phase,skillPhase:phase});
          p.x=b.x-520; p.y=b.y+260; p.vx=0; p.vy=0; p.kick=0; p.flash=0; p.rollT=0;
          g.cam.x=b.x; g.cam.y=b.y; window.__fixtureBoss=b; return true; };
        return true; })()`);
      const bfocus = { boss: 'window.__fixtureBoss' };
      for (const type of ['goose', 'harborBoss', 'foundryBoss', 'broodQueen', 'frostMarshal', 'ironGuard', 'duckKing']) {
        await ageB(1.5);
        await evaluate(`window.__bossAt('${type}',0)`);
        await snap(`boss-${type}`, w, h, `BOSS ${type} 一阶段，静止站立（无受击、无开火）`, bfocus);
        await evaluate(`(() => { window.__fixtureBoss.aim=-2.1; return true; })()`);
        await snap(`boss-${type}-back`, w, h, `BOSS ${type} 一阶段 3/4 背面，看背负的专属件`, bfocus);
        await evaluate(`(() => { window.__fixtureBoss.aim=.55; return true; })()`);
        if (['goose', 'harborBoss', 'ironGuard'].includes(type)) {
          await evaluate(`(() => { const b=window.__fixtureBoss; b.phase=1; b.skillPhase=1; return true; })()`);
          await sleep(150); await ageB(.2);
          await snap(`boss-${type}-transform`, w, h, `BOSS ${type} 进入二阶段 0.2 秒：变身闪白 + 鼓起 + 碎片 + 冲击环`, bfocus);
          await ageB(1.8);
          await snap(`boss-${type}-p2`, w, h, `BOSS ${type} 二阶段外观（静止、无受击）：护甲脱落、眼睛发光、压暗、脚下光环`, bfocus);
        }
      }
    }
    if (process.env.SKILLS === '1' || process.env.H1 === '1' || process.env.AIR === '1') {
      // M3 技能场景：在同一块空地上依次刷出对应 BOSS，直接写入蓄力状态（special/specialT/castSkill），逻辑仍冻结。
      // mineStyle 按 g.mapId 选外观，所以锚雷/蛋雷场景临时把 mapId 改成对应战区，拍完还原。
      await evaluate(`(() => {
        const g=window.__duck, p=g.player;
        window.__fixtureBandit && (window.__fixtureBandit.dead=true);
        window.__realMapId ??= g.mapId;
        window.__fixBoss=(type)=>{
          for(const e of g.enemies) if(e.def?.boss) e.dead=true;
          const b=g.spawnEnemy(type,1740,1326,'hunt');
          b.x=1740; b.y=1326; b.vis=1; b.visA=1; b.canSee=true; b.flash=0; b.hurtT=0; b.kick=0; b.vx=0; b.vy=0; b.walk=0;
          p.x=b.x-330; p.y=b.y+150; p.vx=0; p.vy=0; p.kick=0; p.flash=0; p.rollT=0; p.walk=0;
          p.aim=Math.atan2(b.y-p.y,b.x-p.x); b.aim=Math.atan2(p.y-b.y,p.x-b.x);
          b.skillPhase=0; b.phase=0; b.marks=[]; b.lines=[]; g.mines.length=0; g.fires.length=0; g.rangeBombs.length=0;
          g.cam.x=(p.x+b.x)/2; g.cam.y=(p.y+b.y)/2; g.boss=b; window.__fixtureBoss=b; return b; };
        return true; })()`);
      const focus = { player: 'window.__duck.player', boss: 'window.__fixtureBoss' };
      // 逻辑冻结时 realT 不走，残留贴花与冲击帧不会推进；手动推进渲染时间 secs 秒。
      const age = async secs => { for (let i = 0; i < Math.round(secs / .1); i++) { await evaluate('window.__duck.realT += .1'); await sleep(60); } };
      const scene = async (name, note, body) => {
        await age(3.2);
        await evaluate(`(() => { const g=window.__duck, p=g.player; ${body}; return true; })()`);
        await snap(name, w, h, note, focus);
      };

      if (process.env.H1 === '1') {
        // H1 新招：用游戏自己的 bossPrep 生成航线/落点（与实战一致），再把蓄力停在指定比例。
        const prep = (type, skill, frac, phase = 0, extra = '') => `const b=window.__fixBoss('${type}'); b.phase=${phase}; b.skillPhase=${phase};
          const ph=b.def.encounter.phases[${phase}]; g.bossPrep(b,'${skill}',ph); b.castSkill='${skill}'; b.specialT=(ph.windup||.8)*${frac}; ${extra}`;
        const shot = async (name, note, body) => { await age(3.2); await evaluate(`(() => { const g=window.__duck, p=g.player; g.texts.length=0; ${body}; return true; })()`); await snap(name, w, h, note, focus); };
        await shot('h1-goose-quake', '鹅老大·三段震地：第 2 段蓄力（三道台阶环，当前段高亮，脚下三颗计数灯亮 2 颗）',
          `const b=window.__fixBoss('goose'); const ph=b.def.encounter.phases[0]; b.special='honkWind'; b.castSkill='quake'; b.echo=1; b.specialT=.2;`);
        await shot('h1-harbor-anchorRing', '铁钩船长·锚雷环阵：8 颗锚雷围住玩家，黄铜锚链连成一圈', `g.mapId='harbor';` + prep('harborBoss', 'anchorRing', .4));
        await shot('h1-foundry-slagRain', '炉心监工·熔渣雨：三条平行熔渣带，空中熔渣滴下坠', `g.mapId=window.__realMapId;` + prep('foundryBoss', 'slagRain', .4));
        await shot('h1-brood-sporeSplit', '孵巢鸭后·孢子囊分裂：三颗孢子囊扇形外飞并裂成两颗', `g.mapId='hatchery';` + prep('broodQueen', 'sporeSplit', .35));
        await shot('h1-frost-iceBox', '霜羽元帅·冰墙围合：玩家左右和身后长出冰棱，只留朝向 BOSS 的缺口', `g.mapId=window.__realMapId;` + prep('frostMarshal', 'iceBox', .3));
        await shot('h1-ironGuard-gunRun', '铁壁统领·扫射突击：两条交叉扫射线 + X 准星 + 冲锋虚线', prep('ironGuard', 'gunRun', .4));
        await evaluate(`(() => { const g=window.__duck; g.mapId=window.__realMapId; for(const e of g.enemies) if(e.def?.boss){e.special=null;e.castSkill=null;} return true; })()`);
      }
      if (process.env.AIR === '1') {
        // 空袭载具：走游戏自己的 bossPrep + bossNew 生成真实空袭载具，再把它们挪到镜头内（沿自己航线前进）后冻结。
        const strike = (type, skill, f) => `const b=window.__fixBoss('${type}'); g.texts.length=0; const ph=b.def.encounter.phases[0];
          g.vehicles=g.vehicles.filter(v=>!v.airstrike); g.bossPrep(b,'${skill}',ph);`;
        const release = (skill, f) => `const b=window.__fixtureBoss, ph=b.def.encounter.phases[0]; g.bossNew(b,'${skill}',ph); b.special=null;
          for(const v of g.vehicles) if(v.airstrike){ const L=Math.hypot(v.airstrike.endX-v.x,v.airstrike.endY-v.y), k=${f};
            v.x+= (v.airstrike.endX-v.x)*k; v.y+=(v.airstrike.endY-v.y)*k; }
          g.cam.x=p.x+60; g.cam.y=p.y-40;`;
        for (const [name, type, skill, f, note] of [
          ['air-foundry-slagRain', 'foundryBoss', 'slagRain', .42, '赤炉工厂·熔渣雨：投放者为四旋翼熔渣吊桶无人机（原为战斗机）'],
          ['air-ironGuard-strafe', 'ironGuard', 'gunRun', .45, '铁壁统领·扫射突击：投放者为双涵道装甲运输艇（原为战斗机）'],
          ['air-brood-sporeSplit', 'broodQueen', 'sporeSplit', .25, '孵巢鸭后·孢子囊分裂：投放者为飞行孢子囊（按 BOSS 判定，不再只认地图）'],
        ]) {
          await age(1);
          await evaluate(`(() => { const g=window.__duck, p=g.player; ${strike(type, skill, f)}; return true; })()`);
          await age(.2); // 让渲染端在前摇期间看到航线（实战中前摇持续 0.6–1 秒）
          await evaluate(`(() => { const g=window.__duck, p=g.player; ${release(skill, f)}; return true; })()`);
          await age(.1);
          await snap(name, w, h, note, focus);
        }
        await evaluate(`(() => { const g=window.__duck; g.vehicles=g.vehicles.filter(v=>!v.airstrike); return true; })()`);
      }
      const wind = (type, special, skill, frac) => `const b=window.__fixBoss('${type}'); const ph=b.def.encounter.phases[0];
        b.special='${special}'; b.castSkill=${skill ? `'${skill}'` : 'null'}; b.specialT=(ph.windup||.8)*${frac};`;
      if (process.env.SKILLS === '1') {
      await scene('m3-slam-wind', '鹅老大震地蓄力 60%：裂纹从脚下扩散', wind('goose', 'honkWind', 'slam', .4));
      await evaluate(`(() => { const b=window.__fixtureBoss; b.special=null; b.castSkill=null; return true; })()`);
      await sleep(200); await age(.2);
      await snap('m3-slam-impact', w, h, '鹅老大震地落地 0.2 秒：冲击环 + 裂纹残留', focus);
      await age(.9);
      await snap('m3-slam-residue', w, h, '震地落地 1.1 秒：只剩裂纹残留（约 2.4 秒后淡出）', focus);
      await scene('m3-charge-wind', '铁钩船长冲锋蓄力 70%：箭头条 + 后蹲', wind('harborBoss', 'chargeWind', 'charge', .3) +
        `b.cdx=Math.cos(b.aim); b.cdy=Math.sin(b.aim);`);
      await scene('m3-charge-impact', '冲锋结束：冲击坑残留', `const b=window.__fixtureBoss; b.special='charge'; window.__duck.update=()=>{};`);
      await evaluate(`(() => { const b=window.__fixtureBoss; b.special=null; return true; })()`);
      await sleep(200);
      await evaluate(`(() => { const b=window.__fixtureBoss; b.x+=150; b.y-=40; return true; })()`);
      await age(.7);
      await snap('m3-charge-crater', w, h, '冲锋结束 0.7 秒：冲击坑残留', focus);
      await scene('m3-anchor-mines', '铁钩船长布雷：落点闪烁（黄铜/深海蓝）+ 已布锚雷', `g.mapId='harbor';` + wind('harborBoss', 'newWind', 'mines', .3) +
        `for(let k=0;k<5;k++){const a=k*1.25,d=90+k*28; b.marks.push({x:p.x+Math.cos(a)*d,y:p.y+Math.sin(a)*d,mine:true});}
         for(let k=0;k<3;k++) g.mines.push({x:p.x+60+k*70,y:p.y-110+k*20,t:1,arm:k?0:.5,r:70,label:'锚雷'});`);
      await scene('m3-brood', '孵巢鸭后：召唤蓄力蛋巢 + 蛋雷 + 孢子云毒雾 + 孢子囊', `g.mapId='hatchery';` + wind('broodQueen', 'summonWind', 'summon', .3) +
        `for(let k=0;k<3;k++) g.mines.push({x:p.x+40+k*75,y:p.y-120+k*25,t:1,arm:0,r:70,label:'蛋雷'});
         g.fires.push({x:p.x-40,y:p.y-150,t:1,r:67,dur:6,tick:0,hostile:true});
         g.rangeBombs.push({x:p.x+120,y:p.y+40,z:60,vx:0,vy:0,napalm:{endX:0,endY:0,skill:'napalm',damage:0,duration:5}});
         const v=g.spawnVehicle({kind:'fighter',x:p.x+230,y:p.y-30,heading:0,hostile:true}); v.altitude=112; v.flying=true;
         v.airstrike={endX:p.x+1200,endY:p.y,skill:'napalm',damage:0,duration:5}; window.__pod=v;`);
      await evaluate(`(() => { const g=window.__duck; g.mapId=window.__realMapId; const i=g.vehicles.indexOf(window.__pod); if(i>=0) g.vehicles.splice(i,1); return true; })()`);
      await scene('m3-pulse', '炉心监工热浪蓄力：同心波纹（熔渣橙）', wind('foundryBoss', 'honkWind', 'pulse', .5));
      await scene('m3-strafe', '铁壁统领扫射预警：弹道虚线（铁灰）', wind('ironGuard', 'newWind', 'strafe', .5) +
        `const a=.35; b.lines.push({x0:p.x-Math.cos(a)*600,y0:p.y-Math.sin(a)*600,x1:p.x+Math.cos(a)*600,y1:p.y+Math.sin(a)*600,w:70});`);
      await scene('m3-napalm', '炉心监工熔渣泼洒预警：沿线落点圈 + 燃烧区', wind('foundryBoss', 'newWind', 'napalm', .5) +
        `const a=-.5; b.lines.push({x0:p.x-Math.cos(a)*600,y0:p.y-Math.sin(a)*600,x1:p.x+Math.cos(a)*600,y1:p.y+Math.sin(a)*600,w:60});
         g.fires.push({x:p.x+90,y:p.y+30,t:1,r:67,dur:6,tick:0,hostile:true});`);
      }
    }

    if (process.env.D === '1') {
      // D 项：冻结逻辑，在空地上摆 3 个敌人，直接调用游戏自己的 damageEnemy/damagePlayer，再手动推进渲染时间拍反馈。
      const ageD = async secs => { for (let i = 0; i < Math.round(secs / .05); i++) { await evaluate('window.__duck.realT += .05'); await sleep(40); } };
      await evaluate(`(() => { const g=window.__duck, p=g.player; window.__realUpdate ??= g.update; g.update=()=>{}; g.banner=null; g.texts.length=0;
        for(const e of g.enemies) e.dead=true;
        p.x=1500; p.y=1560; p.vx=p.vy=0; p.kick=0; p.flash=0; p.aim=0; g.cam.x=p.x+120; g.cam.y=p.y-20;
        window.__dEnemies=[['bandit',170,-70],['armored',230,30],['elite',150,110]].map(([t,dx,dy])=>{ const e=g.spawnEnemy(t,p.x+dx,p.y+dy,'hunt');
          Object.assign(e,{vis:1,visA:1,canSee:true,vx:0,vy:0,walk:0,kick:0,flash:0,aim:Math.atan2(-dy,-dx)}); return e; });
        return true; })()`);
      await ageD(1);
      await snap('d-before', w, h, 'D 项基线：三个敌人站定', {});
      await evaluate(`(() => { const g=window.__duck, p=g.player; for(const e of window.__dEnemies) g.damageEnemy(e,9999,1,0,false,e.x,e.y); g.texts.length=0; g.damagePlayer(25,p.x+200,p.y); g.texts.length=0; return true; })()`);
      await ageD(.15);
      await snap('d-kill-015', w, h, '击杀 0.15 秒：被击退、白闪、开始向后倒；受伤红边', {});
      await ageD(.17);
      await snap('d-kill-032', w, h, '击杀 0.32 秒：倒地，即将淡出；红边减弱', {});
    }
    await evaluate(`(() => { const g=window.__duck; g.update=window.__realUpdate; return true; })()`);
  }
  await writeFile(resolve(out, 'manifest.json'), JSON.stringify({ stage, source, capturedAt: new Date().toISOString(), shots, errors, warnings }, null, 2));
  console.log('errors', errors.length, 'warnings', warnings.length);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
}
