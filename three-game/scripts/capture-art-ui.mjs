/** Reproducible visual review only; isolated Chrome profile, no game source/save changes. */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stage = process.argv[2] || 'before';
const source = process.argv[3] || 'http://localhost:5174/';
const out = resolve(root, 'docs/art-ui-pass', stage);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-art-review-'));
const legacyHeadless = process.env.DUCK_ART_LEGACY_HEADLESS === '1';
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  ...(legacyHeadless ? ['--headless=old', '--single-process', '--in-process-gpu', '--no-sandbox', '--use-angle=swiftshader', '--js-flags=--jitless'] : ['--headless=new']),
  '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--mute-audio', '--force-device-scale-factor=1', '--no-default-browser-check', '--disable-component-update', 'about:blank',
], { stdio: process.env.DUCK_ART_CHROME_LOG === '1' ? ['ignore', 'ignore', 'inherit'] : 'ignore', windowsHide: true });
const errors = [], warnings = [], shots = [];
const streakChecks = [];
let touchReview = false;
let ws;
try {
  await mkdir(out, { recursive: true });
  console.log('Chrome capture PID', chrome.pid, 'profile', profile);
  let port;
  for(let i=0;i<300;i++){
    try { port=Number((await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]); } catch {}
    if(port)break;
    await sleep(150);
  }
  if(!port)throw new Error('Chrome DevToolsActivePort missing');
  console.log('CDP port', port);
  let target;
  for (let i = 0; i < 100; i++) {
    try { target = (await (await fetch(`http://localhost:${port}/json/list`,{signal:AbortSignal.timeout(1500)})).json()).find(t => t.type === 'page'); } catch {}
    if (target) break;
    await sleep(150);
  }
  if (!target) throw new Error('Capture Chrome did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); if (p) m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push({ kind: 'exception', detail: m.params.exceptionDetails });
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      const entry = { kind: m.params.type, detail: m.params.args.map(a => a.value ?? a.description).join(' ') };
      (m.params.type === 'error' ? errors : warnings).push(entry);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; const timer=setTimeout(()=>{pending.delete(n);reject(new Error('CDP timeout '+method));},30000);pending.set(n, { resolve:value=>{clearTimeout(timer);resolve(value);}, reject:error=>{clearTimeout(timer);reject(error);} }); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, label) => {
    for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await sleep(150); }
    throw new Error(`Timed out: ${label}`);
  };
  const click = async expression => {
    const state = await evaluate(`[...document.querySelectorAll('button')].map(b=>({text:b.textContent.trim(),label:b.getAttribute('aria-label'),disabled:b.disabled}))`);
    const result = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => !b.disabled && (${expression})); if (!b) return false; b.click(); return true; })()`);
    if (!result) throw new Error('Button missing: ' + expression + '\n' + JSON.stringify(state));
    await sleep(450);
  };
  const snap = async (name, w, h, note) => {
    await evaluate('document.fonts.ready.then(()=>true)');
    await evaluate(`Promise.all([document.fonts.load('700 20px "DuckOps Numbers"'),document.fonts.load('400 20px "DuckOps Display"'),document.fonts.load('400 16px "DuckOps Text SC"')]).then(()=>true)`);
    await sleep(450);
    const file = `${touchReview ? 'touch-' : ''}${w}x${h}-${name}.png`;
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(resolve(out, file), Buffer.from(image.data, 'base64'));
    const state = await evaluate(`({stage:document.querySelector('.tactical-lobby')?.getAttribute('data-stage'),mode:window.__duck?.mode,mapId:window.__duck?.mapId,t:window.__duck?.t,boss:window.__duck?.boss?.type,player:window.__duck&&{x:window.__duck.player.x,y:window.__duck.player.y},viewport:[innerWidth,innerHeight],touchMode:window.__duck?.input?.touchMode})`);
    if (stage === 'R2' && name === 'island-start') {
      state.playerScreen = await evaluate(`(() => {
        const g = window.__duck, x = innerWidth / 2, y = innerHeight / 2;
        const center = g.groundFromScreen(x, y), unit = g.groundFromScreen(x + 1, y + 1);
        return [x + (g.player.x - center.x) / (unit.x - center.x), y + (g.player.y - center.y) / (unit.y - center.y)];
      })()`);
      if (Math.hypot(state.playerScreen[0] - w / 2, state.playerScreen[1] - h / 2) > 2) {
        throw new Error(`Opening camera is off-center: ${state.playerScreen}`);
      }
    }
    const interaction = await evaluate(`(() => {
      const visible=[...document.querySelectorAll('button,[role="button"],input')].filter(b=>{const r=b.getBoundingClientRect(),s=getComputedStyle(b);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&s.pointerEvents!=='none';});
      const buttons=visible.map(b=>{const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,inside=x>=0&&y>=0&&x<innerWidth&&y<innerHeight,top=inside?document.elementFromPoint(x,y):null,covered=inside&&top&&top!==b&&!b.contains(top);return {label:b.getAttribute('aria-label')||b.textContent.trim().slice(0,60),rect:{x:r.x,y:r.y,width:r.width,height:r.height},disabled:!!b.disabled,clipped:r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight,inScrollContainer:!!b.closest('.scroll-y,[role="listbox"]'),centerCovered:!!covered,coveredBy:covered?top.tagName+'.'+top.className:null};});
      const input=window.__duck?.input,layout=input?.layout;
      const touchButtons=input?.touchMode&&layout?[...layout.btns,layout.interact,layout.pause].map(b=>({...b,outsideViewport:b.x-b.r<0||b.y-b.r<0||b.x+b.r>innerWidth||b.y+b.r>innerHeight})):[];
      return {buttons,touchButtons,clippedButtonCount:buttons.filter(b=>b.clipped).length,coveredButtonCount:buttons.filter(b=>b.centerCovered).length,documentOverflow:{x:document.documentElement.scrollWidth>innerWidth,y:document.documentElement.scrollHeight>innerHeight},note:'Scrollable list items may intentionally lie outside viewport; center hit-test flags require visual review. Canvas touch positions are layout geometry including conditionally hidden actions.'};
    })()`);
    let fontAudit;
    if (stage === 'R2') {
      const { nodes } = await send('DOM.getFlattenedDocument', { depth: -1 });
      const byId = new Map(nodes.map(node => [node.nodeId, node]));
      const textParents = new Map();
      for (const node of nodes) {
        const parent = byId.get(node.parentId);
        if (node.nodeType !== 3 || !node.nodeValue.trim() || !parent || ['STYLE', 'SCRIPT', 'TITLE'].includes(parent.nodeName)) continue;
        textParents.set(parent.nodeId, `${textParents.get(parent.nodeId) ?? ''}${node.nodeValue}`);
      }
      const dom = (await Promise.all([...textParents].map(async ([nodeId, text]) => {
        const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId });
        return { text, fonts };
      }))).filter(sample => sample.fonts.length);
      const canvas = await evaluate(`Array.from(window.__artCanvasFonts, ([font, text]) => ({font, text:[...text].sort().join('')}))`);
      fontAudit = { dom, canvas };
      await evaluate('window.__artCanvasFonts.clear()');
      if (name === 'character-select') {
        state.operatorPortraits = await evaluate(`Array.from(document.querySelectorAll('[data-operator] img'), image => [image.naturalWidth, image.naturalHeight])`);
        if (state.operatorPortraits.length !== 3 || state.operatorPortraits.some(([width, height]) => width !== 640 || height !== 612)) {
          throw new Error(`Operator portraits did not render at DPR 2: ${JSON.stringify(state.operatorPortraits)}`);
        }
      }
      if (name === 'equipment' && h === 390) {
        state.equipmentFit = await evaluate(`(() => {
          const bottom = document.querySelector('.lobby-step-body').getBoundingClientRect().bottom;
          const custom = document.querySelector('.kit-custom button').getBoundingClientRect().bottom;
          const budget = document.querySelector('.kit-budget input').getBoundingClientRect().bottom;
          return { bottom, custom, budget };
        })()`);
        const { bottom, custom, budget } = state.equipmentFit;
        if (Math.max(custom, budget) > bottom + 1) throw new Error(`Equipment controls clipped: ${JSON.stringify(state.equipmentFit)}`);
      }
    }
    shots.push({ file, note, state, mobile: touchReview, interaction, fontAudit });
    console.log('saved', file);
  };
  await send('Page.enable');
  await send('Runtime.enable');
  if (stage === 'R2') {
    await send('DOM.enable');
    await send('CSS.enable');
  }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (${stage === 'R2'}) {
      window.__artCanvasFonts = new Map();
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
        const sample = window.__artCanvasFonts.get(this.font) ?? new Set();
        for (const character of String(text)) sample.add(character);
        window.__artCanvasFonts.set(this.font, sample);
        return fillText.call(this, text, ...args);
      };
    }
    let artSeed=1202; Math.random=()=>{artSeed=(artSeed*1664525+1013904223)>>>0;return artSeed/4294967296;};
    if (${stage === 'R2'}) window.__resetArtSeed = () => { artSeed = 1202; };
    const extra = new URL(location.href).searchParams.has('uiEvidence');
    localStorage.setItem('duckops3d.save.v1', JSON.stringify({stash:350000,kit:'assault',characterId:'duck',muted:true,raids:7,extracts:extra?1:0,bestValue:0,firstRun:false,trainingCompleted:true,debugMode:false,scores:[],warehouse:{items:extra?[{id:'w_smg',tuned:false,count:1}]:[],supplies:{bandages:6,medkits:3,throwables:{grenade:4}},selected:{}},upgrades:{capacity:0,rollCd:0,speed:0}}));
  ` });
  const rollbackReview = ['rollback','fixes'].includes(stage);
  const viewports = [[1280,720,false],[844,390,false],...(stage==='before'||rollbackReview?[]:[[844,390,true]])];
  for (const [w, h, touch] of viewports) {
    touchReview=touch;
    console.log('Opening viewport', w, h);
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: touch });
    await send('Emulation.setTouchEmulationEnabled', { enabled:touch,maxTouchPoints:touch?5:1 });
    await send('Page.navigate', { url: source });
    console.log('Navigation accepted');
    await waitFor(`!!window.__duck && !!document.querySelector('.tactical-lobby') && !document.querySelector('.game-loading')`, 'menu ready');
    await sleep(1200);
    await snap('main-menu', w, h, 'Normal UI with isolated fixture save; first formal map locked after island.');
    await click(`b.textContent.includes('准备出击') || (b.textContent.trim()==='开始行动' && !b.hasAttribute('data-deploy'))`);
    await snap('character-select', w, h, 'Normal first preparation step.');
    await click(`b.textContent.includes('下一步：选择装备')`);
    await snap('equipment', w, h, 'Normal equipment step with assault kit.');
    await click(`b.textContent.includes('下一步：选择战区')`);
    await snap('map-select', w, h, 'Normal map picker; island selected, progression locks visible.');
    if (rollbackReview) await evaluate(`(() => {
      const g = window.__duck, start = g.startRaid;
      const update = g.update;
      g.update = function (dt) {
        if (this.mode==='raid' && this.t >= .3) return;
        return update.call(this,dt);
      };
      g.startRaid = function (kit, training, mapId, ...args) {
        if (training || mapId !== 'island' || this.mapId !== 'island') return start.call(this,kit,training,mapId,...args);
        const spawns = this.map.spawns;
        this.map.spawns = [spawns[${w===1280?1:0}]];
        try { return start.call(this,kit,training,mapId,...args); }
        finally { this.map.spawns = spawns; }
      };
    })()`);
    if (stage === 'R2') await evaluate(`(() => {
      const g = window.__duck;
      const update = g.update;
      const startRaid = g.startRaid;
      g.startRaid = function(...args) {
        window.__resetArtSeed();
        return startRaid.apply(this, args);
      };
      g.update = function(dt) {
        if (this.mode === 'raid' && this.t >= .24) return;
        return update.call(this, dt);
      };
    })()`);
    await click(`b.hasAttribute('data-deploy') && b.textContent.includes('开始行动')`);
    await waitFor(`window.__duck?.mode==='raid' && !document.querySelector('.tactical-lobby') && !document.querySelector('.deploy-loading')`, 'raid entered');
    if (stage === 'R2') {
      await waitFor(`window.__duck?.t >= .24`, 'first quarter-second of normal raid updates');
    } else {
      if (rollbackReview) await waitFor(`window.__duck?.t >= .3`, 'opening raid freeze');
      else await sleep(2400);
      await evaluate(`(() => { const g=window.__duck; g.__artUpdate=g.update; g.update=()=>{}; g.t=.3; g.realT=.3; g.player.hp=g.player.maxHp; g.cam.trauma=0; return true; })()`);
    }
    await snap('island-start', w, h, 'Actual island spawn; simulation frozen in this disposable tab for repeatable review. R2 measures the unmodified camera projection during the opening.');
    await evaluate(`(() => { const g=window.__duck,p=g.player; g.banner=null; g.t=24; g.realT=24;g.cam.x=p.x;g.cam.y=p.y;g.cam.sx=0;g.cam.sy=0; g.enemies.forEach(e=>e.dead=true); [['bandit',170,-100],['shield',-180,85],['elite',280,130]].forEach(([type,dx,dy])=>{ const e=g.spawnEnemy(type,p.x+dx,p.y+dy,'hunt'); e.huntT=60;e.alertT=5;e.canSee=true;e.state='hunt';e.vis=1;e.visA=1; }); p.aim=-.5; p.hp=p.maxHp*.72; for(let i=0;i<7;i++){const a=-.75+i*.12;g.bullets.push({x:p.x+Math.cos(a)*110,y:p.y+Math.sin(a)*110,ox:p.x,oy:p.y,vx:Math.cos(a)*900,vy:Math.sin(a)*900,dmg:24,life:.6,from:0,pierce:0,src:null,w:2.3,crit:false,shape:'needle'});} return true; })()`);
    if (['P2', 'R2'].includes(stage)) await evaluate(`(() => {
      const g = window.__duck, p = g.player;
      const particle = (type, x, y, size, color, z = 0) => {
        const q = g.P(type, x, y, 0, 0, .5, size, color);
        if (q) q.z = z;
      };
      particle(9, p.x + 20, p.y - 11, 12, '#fff3c4', 13);
      particle(5, p.x + 7, p.y - 23, 4, '#e2b04a', 7);
      for (let i = 0; i < 4; i++) {
        particle(7, p.x - 8 - i * 7, p.y + 12 + i * 2, 6 + i, '#9b8f76');
        particle(0, p.x + 165 + i * 5, p.y - 97 - i * 4, 3 + i, '#ffbc76', 11);
      }
      return true;
    })()`);
    await snap('combat', w, h, 'Browser-only staged island fight using existing spawnEnemy and bullet data, with combat effect samples in P2.');
    if (rollbackReview) {
      const runStreak = count => evaluate(`(() => {
        const g=window.__duck,p=g.player, checks=[];
        const prior = g.stats.killScore;
        g.combatBanners.length=0;
        g.streak=0;
        g.lastKillT=-10;
        for(let i=1;i<=${count};i++){
          const e=g.spawnEnemy('bandit',p.x+120+i*6,p.y-90,'hunt');
          const previousScore=g.stats.killScore;
          g.killEnemy(e,0,1);
          if(i>=3) checks.push({kill:i, message:g.combatBanner.text,
            bannerPoints:g.combatBanner.points, scoredBonus:g.stats.killScore-previousScore-e.def.score});
        }
        g.combatBanner.t=.75;
        return {checks, gained:g.stats.killScore-prior};
      })()`);
      const triple = await runStreak(3);
      await snap('combat-banner', w, h, 'Existing three-kill score and banner triggered through actual kill processing.');
      const five = await runStreak(5);
      if (JSON.stringify(five.checks.map(x=>[x.message,x.scoredBonus])) !== JSON.stringify([['三杀',450],['四杀',600],['五杀',750]]))
        throw new Error('Unexpected existing streak scores: '+JSON.stringify(five));
      streakChecks.push({ viewport:[w,h], triple, five });
    }
    const boss = await evaluate(`(() => { const g=window.__duck; g.startRaid('assault',false,'island','duck'); g.update=()=>{}; const p=g.player,b=g.enemies.find(e=>e.def?.boss); if(!b)return null; p.x=b.x-220;p.y=b.y+90;g.cam.x=p.x;g.cam.y=p.y;g.cam.sx=0;g.cam.sy=0;g.cam.trauma=0;g.banner=null;g.t=48;g.realT=48;p.aim=Math.atan2(b.y-p.y,b.x-p.x); b.state='hunt';b.huntT=90;b.alertT=9;b.canSee=true;b.vis=1;b.visA=1;b.hp*=.65;g.boss=b; return {type:b.type,name:b.def.name}; })()`);
    if (!boss) throw new Error('Boss fixture missing');
    await snap('boss-fight', w, h, 'Browser-only island boss fixture at 65% HP; existing game models/HUD render it.');
    if (rollbackReview) {
      const extra = new URL(source);
      extra.searchParams.set('uiEvidence','1');
      await send('Page.navigate', { url: extra.href });
      await waitFor(`!!window.__duck && !!document.querySelector('.lobby-home') && !document.querySelector('.game-loading')`, 'warehouse fixture');
      await click(`b.textContent.trim()==='背包'`);
      await waitFor(`!!document.querySelector('dialog[open] .armory-body')`, 'warehouse dialog');
      await snap('warehouse-single',w,h,'Isolated warehouse with one MP5 and no other equipment cards.');
      await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b=>b.getAttribute('aria-label')==='关闭')?.click()`);
      await send('Page.navigate', { url: extra.href });
      await waitFor(`!!window.__duck && !!document.querySelector('.lobby-home') && !document.querySelector('.game-loading')`, 'second map fixture');
      await click(`b.textContent.includes('准备出击')`);
      await click(`b.textContent.includes('下一步：选择装备')`);
      await click(`b.textContent.includes('下一步：选择战区')`);
      if (stage === 'fixes') {
        const rail = await evaluate(`(() => { const r=document.querySelector('.zone-scroll-rail').getBoundingClientRect(); return { x:r.x+r.width/2,y:r.y+12,h:r.height-24 }; })()`);
        if (rail.x >= w || rail.y+rail.h >= h || rail.h <= 0) throw new Error('Zone scrollbar is outside the viewport');
        await send('Input.dispatchMouseEvent',{type:'mousePressed',x:rail.x,y:rail.y,button:'left',buttons:1,clickCount:1});
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:rail.x,y:rail.y+rail.h/6,button:'left',buttons:1});
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:rail.x,y:rail.y+rail.h/6,button:'left',buttons:0,clickCount:1});
        await waitFor(`document.querySelector('.war-table-chart').getAttribute('aria-label')?.includes('货港')`, 'drag scrollbar to zone 2');
      } else {
        await click(`b.textContent.includes('盐雾货港')`);
      }
      await snap('zone-2-scrollbar',w,h,'Unlocked second theater. In the fixes build, CDP pointer drag selects zone 2 using only the scrollbar.');
    }
    if(touchReview){
      await evaluate(`(() => { const g=window.__duck; g.startRaid('assault',true,'island','duck');g.update=()=>{};g.banner=null;g.t=4;g.realT=4;g.tutorialT=4;g.cam.trauma=0;return true; })()`);
      await snap('smoke-training-checklist',w,h,'Extra touch smoke: real training map with task checklist after the two-second introduction.');
      const multi=await evaluate(`(() => { const g=window.__duck;g.startRaid('assault',false,'mausoleum','duck');g.update=()=>{};g.activeVehicle=null;g.drivingSidearm=false;g.banner=null;g.t=48;g.realT=48;g.gauntletStage=4;const p=g.player,bs=g.enemies.filter(e=>e.def?.boss).slice(0,2);if(bs.length<2)return {bosses:bs.length};const x=bs[0].x,y=bs[0].y;p.x=x-220;p.y=y+120;g.cam.x=p.x;g.cam.y=p.y;g.cam.sx=0;g.cam.sy=0;g.cam.trauma=0;bs.forEach((b,i)=>{b.x=p.x+210+i*160;b.y=p.y+(i?-80:80);b.hp*=.65;b.vis=1;b.visA=1;b.state='hunt';b.huntT=90;b.alertT=9;b.canSee=true;});g.boss=bs[0];p.aim=Math.atan2(bs[0].y-p.y,bs[0].x-p.x);return {bosses:bs.length,types:bs.map(b=>b.type)};})()`);
      if(multi.bosses<2)await evaluate(`(() => {const g=window.__duck,p=g.player;const bs=g.enemies.filter(e=>e.def?.boss);if(!bs.length)bs.push(g.spawnEnemy('frostMarshal',p.x+220,p.y-80,'hunt'));while(bs.length<2)bs.push(g.spawnEnemy('ironGuard',bs[0].x+160,bs[0].y-160,'hunt'));p.x=bs[0].x-220;p.y=bs[0].y+120;g.cam.x=p.x;g.cam.y=p.y;g.cam.sx=0;g.cam.sy=0;g.cam.trauma=0;bs.forEach((b,i)=>{b.x=p.x+210+i*160;b.y=p.y+(i?-80:80);b.hp*=.65;b.vis=1;b.visA=1;b.state='hunt';b.huntT=90;b.alertT=9;b.canSee=true;g.engagedBossIds?.add(b.id);});g.boss=bs[0];return true;})()`);
      await evaluate(`(() => {
        const g = window.__duck;
        g.zoneName = '王座大厅';
        g.zoneT = 1.5;
        return true;
      })()`);
      await snap('smoke-multi-boss',w,h,'Extra touch smoke: two bosses, gauntlet objective and active area label.');
      await evaluate(`(() => { const g=window.__duck;g.startRaid('assault',false,'island','duck');g.update=()=>{};g.banner=null;g.t=80;g.realT=80;g.enemies.forEach(e=>e.dead=true);g.boss=null;const p=g.player,z=g.extracts[0];p.x=z.x;p.y=z.y;g.cam.x=p.x;g.cam.y=p.y;g.cam.sx=0;g.cam.sy=0;g.cam.trauma=0;g.exZone=z;g.exProg=3.2;g.msgs=[{text:'正在撤离 · 保持警戒',color:'#b8ffd4',t:3}];return true; })()`);
      await snap('smoke-extraction-countdown',w,h,'Extra touch smoke: exit countdown at 3.2/6 seconds plus dynamic message, checking safe areas around fixed touch buttons.');
    }
  }
  const manifest = { stage, capturedAt: new Date().toISOString(), source, browser: await send('Browser.getVersion'), method: 'Existing project CDP screenshot pattern in isolated temporary Chrome profile; fixture state applies only in browser memory.', resolutions: [[1280,720],[844,390]], mobile: false, deviceScaleFactor: 1, shots, errors, warnings, streakChecks };
  await writeFile(resolve(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  if(stage!=='before') {
    const stages=[];
    for(const name of ['P0','P1','P2','R2','rollback','fixes']){
      try{ stages.push(JSON.parse(await readFile(resolve(root,'docs/art-ui-pass',name,'manifest.json'),'utf8'))); }catch{}
    }
    const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
    const labels={'main-menu':'主菜单','character-select':'选角','equipment':'配装','map-select':'选图','island-start':'鸭鸭岛开局','combat':'局内战斗','boss-fight':'Boss 战'};
    const sections=stages.map(m=>{
      const previous = m.stage === 'R2' ? {dir:'P2', label:'P2'} : {dir:'before', label:'改动前'};
      const figure = (dir, label, file, alt) => `<figure><figcaption>${label}</figcaption><a href="${dir}/${file}"><img loading="lazy" src="${dir}/${file}" alt="${label} ${escape(alt)}"></a></figure>`;
      const pairs = m.shots.filter(s=>!s.mobile).map(s=>{
        const slug=s.file.replace(/^\d+x\d+-/,'').replace('.png','');
        const label=labels[slug]||slug;
        const compare = m.stage === 'fixes' && !labels[slug] ? {dir:'rollback',label:'修复前'} : previous;
        return `<article><h3>${escape(label)} · ${s.state.viewport.join('×')}</h3><div class="pair">${m.stage==='rollback'&&!labels[slug]?'':figure(compare.dir,compare.label,s.file,label)}${figure(m.stage,m.stage,s.file,label)}</div></article>`;
      }).join('');
      const touch = m.shots.filter(s=>s.mobile).map(s=>figure(m.stage,escape(s.file),s.file,s.file)).join('');
      return `<section id="${m.stage}"><h2>${m.stage}</h2><p>${m.shots.length} 张截图；控制台报错 ${m.errors.length}；<a href="${m.stage}/manifest.json">状态与点击区域记录</a></p>${pairs}<details><summary>844×390 触控模拟补充图</summary><div class="touch">${touch}</div></details></section>`;
    }).join('');
    const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>鸭鸭鸭行动3D 美术UI逐级对照</title><style>body{margin:0;padding:24px;background:#171c18;color:#eef0e8;font:16px/1.6 system-ui,sans-serif}main{max-width:1800px;margin:auto}h1{font-size:28px}h2{border-bottom:2px solid #e2bc4c;padding:16px 0}a{color:#e2bc4c}nav{display:flex;gap:24px}.pair,.touch{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0;min-width:0}figcaption{padding:4px 0;color:#c6cbb8}img{display:block;width:100%;height:auto;background:#222}article{margin:24px 0 40px}summary{cursor:pointer}section{scroll-margin-top:16px}@media(max-width:800px){body{padding:12px}.pair,.touch{grid-template-columns:1fr}}</style><main><h1>鸭鸭鸭行动3D · 美术与UI对照</h1><p>每一级保留1280×720、844×390的同组页面。主验收为desktop emulation、DPR=1；触屏图在各级附录。战斗与Boss为独立临时浏览器中的测试状态，不修改玩法源码或用户存档。</p><nav>${stages.map(m=>`<a href="#${m.stage}">${m.stage}</a>`).join('')}<a href="baseline.json">原始构建基线</a></nav>${sections}</main></html>`;
    await writeFile(resolve(root,'docs/art-ui-pass/index.html'),html);
  }
  console.log(JSON.stringify({ stage, screenshots: shots.length, errors: errors.length, warnings: warnings.length, output: out }));
} finally {
  ws?.close();
  if(chrome.pid)await new Promise(resolve=>spawn('taskkill',['/PID',String(chrome.pid),'/T','/F'],{stdio:'ignore',windowsHide:true}).on('exit',resolve));
  await sleep(300);
  // Delete only the exact temporary profile path returned by mkdtemp.
  if (profile.startsWith(resolve(tmpdir(), 'duck-art-review-'))) await rm(profile, { recursive: true, force: true }).catch(()=>{});
}
