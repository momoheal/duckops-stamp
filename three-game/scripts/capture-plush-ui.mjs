/**
 * Usage: node scripts/capture-plush-ui.mjs <outDir> [Vite URL]
 * Screenshots every front-end surface of the 3D build (lobby steps, dialogs, HUD, pause, results)
 * in headless Chrome so a UI restyle can be reviewed side by side.
 */
import { spawn, execSync } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || resolve(root, 'docs/plush-ui'));
const source = new URL(process.argv[3] || 'http://localhost:5177/');
const only = new Set(process.argv.slice(4));
const verifyPreparation = process.env.DUCK_VERIFY_PREPARATION === '1';
const verifyRound3 = process.env.DUCK_VERIFY_ROUND3 === '1';
const verifyRound4 = process.env.DUCK_VERIFY_ROUND4 === '1';
const verifyTuning = process.env.DUCK_VERIFY_TUNING === '1';
const verifyRound7 = process.env.DUCK_VIEW === '944x384' && !verifyRound4 && !verifyRound3 && !verifyPreparation;
const verifyShortEquipment = process.env.DUCK_VIEW === '944x361' && !verifyRound4 && !verifyRound3 && !verifyPreparation;
const verifyLayout = verifyTuning || verifyShortEquipment || verifyRound7 || verifyRound4 || verifyRound3 || verifyPreparation || process.env.DUCK_VERIFY_LAYOUT === '1';
const traceBody = process.env.DUCK_TRACE_BODY === '1';
const locale = process.env.DUCK_LOCALE === 'en' ? 'en' : 'zh';
const expectedTitle = locale === 'en' ? 'DuckOps' : '小鸭特攻';
const layoutRecords = [];
const round4Checks = {};
// 视口尺寸可用 DUCK_VIEW=390x844 覆盖（竖屏手机检查）。
const [viewW, viewH] = (process.env.DUCK_VIEW || '1280x720').split('x').map(Number);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp(resolve(tmpdir(), 'duck-plush-ui-'));
const chrome = spawn(process.env.DUCK_ART_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  `--window-size=${viewW},${viewH}`, ...(verifyLayout ? [] : ['--hide-scrollbars']), '--no-first-run', '--disable-extensions',
  '--mute-audio', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1', '--no-default-browser-check',
  '--disable-component-update', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

const errors = [];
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
    try { target = (await (await fetch(`http://localhost:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(150);
  }
  if (!target) throw new Error('Capture Chrome did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); if (p) m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); bad(new Error('CDP timeout ' + method)); }, 60000);
    pending.set(n, { resolve: v => { clearTimeout(timer); ok(v); }, reject: e => { clearTimeout(timer); bad(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, label, tries = 500) => {
    for (let i = 0; i < tries; i++) { if (await evaluate(expression)) return; await sleep(600); }
    throw new Error('timeout waiting for ' + label);
  };
  const click = async expression => {
    const ok = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => !b.disabled && (${expression})); if (!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error('button not found: ' + expression);
    await sleep(320);
  };
  const shot = async name => {
    if (only.size && !only.has(name)) return;
    await evaluate('document.fonts.ready.then(() => true)');
    await sleep(260);
    if (verifyPreparation || verifyRound3 || verifyRound4) await evaluate(`Promise.all(
      [...document.querySelectorAll('.pl-flip-faces, .pl-flip-face:not([inert]), .lobby-step-body')].flatMap(node =>
        node.getAnimations().map(animation => animation.finished.catch(() => {})))
    ).then(() => true)`);
    if (verifyLayout && !verifyRound7 && !verifyShortEquipment && !verifyTuning) {
      const layout = await evaluate(`(() => {
        const visible = e => !e.closest('[inert]') && e.getClientRects().length > 0;
        const portraitEquipment = ${verifyRound3} && innerWidth < innerHeight && !!document.querySelector('.lobby[data-stage="equipment"]');
        const selectors = '.lobby-home, .lobby-step-body, dialog[open] .lobby-dialog-content, dialog[open] .lobby-dialog-content > .scroll-y, .war-table-chart, .pl-flip-face, .kit-inspection, .kit-options, .kit-budget-card, .budget-readout, .kit-custom, .doctrine-intel, .pl-overlay, .shop-browser';
        const viewport = { width: innerWidth, height: innerHeight };
        const overflow = [...document.querySelectorAll(selectors)].filter(visible).filter(e => !portraitEquipment || !e.matches('.lobby-step-body')).filter(e => e.scrollHeight - e.clientHeight > 4 || e.scrollWidth - e.clientWidth > 4)
          .map(e => ({ element: e.className, x: e.scrollWidth - e.clientWidth, y: e.scrollHeight - e.clientHeight }));
        const important = '.lobby-step-actions button, .operator-dossier-grid, .kit-weapon-stage, .kit-stats, .kit-budget, .budget-heading, .budget-heat, .budget-notes, .kit-price-row, .kit-custom .lobby-button, .pl-flip-toggle, .zone-map-legend, .zone-boss-briefing, .settings-controls, .raid-summary, .zone-board-viewport, .shop-purchase, .shop-intel dl, .museum-exhibit dl, .pl-achievement-card, .pl-actions';
        const clipped = [...document.querySelectorAll(important)].filter(visible)
          .filter(e => !portraitEquipment || !e.closest('.lobby-step-body')).filter(e => {
          const r = e.getBoundingClientRect();
          const box = e.closest('dialog[open] .lobby-dialog-content, .lobby-step-body, .pl-overlay')?.getBoundingClientRect();
          return r.top < Math.max(0, box?.top ?? 0) - 4 || r.bottom > Math.min(innerHeight, box?.bottom ?? innerHeight) + 4;
        }).map(e => e.className || e.tagName);
        const overlaps = ['.kit-preview > *', '.kit-options-content > *', '.budget-readout > *', '.kit-custom > *'].flatMap(selector => {
          const sections = [...document.querySelectorAll(selector)].filter(visible);
          return sections.slice(1).flatMap((node, i) => sections[i].getBoundingClientRect().bottom > node.getBoundingClientRect().top + 2
            ? [[sections[i].className, node.className]] : []);
        });
        const metrics = {};
        if (${traceBody}) {
          const body = document.querySelector('.lobby-step-body');
          const bodyRect = body.getBoundingClientRect();
          metrics.kids = [...body.children].map(e => {
            const r = e.getBoundingClientRect();
            return { c: (e.className || e.tagName).toString().slice(0, 40), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), sh: e.scrollHeight, ch: e.clientHeight };
          });
          metrics.bodyBox = { top: Math.round(bodyRect.top), bottom: Math.round(bodyRect.bottom), sh: body.scrollHeight, ch: body.clientHeight, ph: getComputedStyle(body).paddingBottom };
        }
        if (${verifyRound3 || verifyRound4}) {
          const rail = document.querySelector('.zone-board-list');
          const button = rail?.querySelector('.zone-board-button');
          if (button) {
            const bounds = rail.getBoundingClientRect();
            const rects = [...rail.querySelectorAll('.zone-board-button')].map(row => row.getBoundingClientRect());
            metrics.zoneCards = {
              full: rects.filter(r => r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1).length,
              partial: rects.filter(r => r.bottom > bounds.top + 1 && r.top < bounds.bottom - 1 &&
                (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1)).length,
              width: button.offsetWidth, height: button.offsetHeight, radius: getComputedStyle(button).borderRadius,
            };
          }
          const canvas = [...document.querySelectorAll('.kit-weapon-3d canvas, .zone-map-webgl')].find(visible);
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            const face = canvas.closest('.pl-flip-face');
            const style = getComputedStyle(face.parentElement);
            metrics.preview = { x: rect.x, y: rect.y, width: rect.width, height: rect.height, pixels: [canvas.width, canvas.height],
              mode: face.closest('.pl-flip-card').dataset.mode, transform: style.transform, backface: getComputedStyle(face).backfaceVisibility };
          }
          const rows = [...document.querySelectorAll('.kit-doctrine-rows > div')];
          if (rows.length) metrics.detailRows = rows.map(row => {
            const label = row.querySelector('dt').getBoundingClientRect();
            const value = row.querySelector('dd').getBoundingClientRect();
            const css = getComputedStyle(row);
            return { height: row.offsetHeight, paddingTop: css.paddingTop, paddingBottom: css.paddingBottom,
              separator: css.borderTopWidth, columnGap: Math.round(value.left - label.right) };
          });
          const budgetNotes = [...document.querySelectorAll('.budget-notes span')];
          if (budgetNotes.length) metrics.budgetNoteHeights = budgetNotes.map(note => note.offsetHeight);
          const home = document.querySelector('.lobby-home-actions');
          if (home) metrics.home = { columns: getComputedStyle(home).gridTemplateColumns,
            top: Math.round(home.getBoundingClientRect().top), heights: [...home.querySelectorAll('button')].map(b => b.offsetHeight) };
          metrics.muteInLobby = !!document.querySelector('.lobby-tools button[aria-pressed]');
          const chart = document.querySelector('.war-table-chart');
          if (chart) {
            const rail = document.querySelector('.zone-board');
            const boardViewport = rail.querySelector('.zone-board-viewport').getBoundingClientRect();
            const choice = rail.querySelector('.zone-board-button[aria-pressed="true"]').getBoundingClientRect();
            const bounds = chart.getBoundingClientRect();
            const safePadding = parseFloat(getComputedStyle(chart.closest('.lobby-layout')).paddingBottom);
            const actions = chart.closest('.lobby-preparation').querySelector('.lobby-step-actions');
            metrics.map = { fraction: bounds.width / chart.parentElement.clientWidth, safeBottom: innerHeight - safePadding - bounds.bottom,
              choiceCenterOffset: Math.abs((choice.top + choice.bottom - boardViewport.top - boardViewport.bottom) / 2),
              choiceWidthFraction: choice.width / boardViewport.width, footer: actions.textContent.trim() };
          }
          const bar = document.querySelector('.kit-options-scrollbar');
          if (bar) {
            const preview = document.querySelector('.kit-inspection').getBoundingClientRect();
            const budget = document.querySelector('.kit-budget-card').getBoundingClientRect();
            const column = bar.closest('.kit-options').getBoundingClientRect();
            const barBox = bar.getBoundingClientRect();
            metrics.loadout = { barWidth: barBox.width, barHeight: barBox.height, columnHeight: column.height,
              rightGap: column.right - barBox.right, scrollRange: Number(bar.getAttribute('aria-valuemax')),
              budgetGap: budget.top - preview.bottom, fee: document.querySelector('.kit-fee-pill')?.textContent.trim(),
              feeInHeader: !!document.querySelector('.kit-doctrine-heading > .kit-fee-pill') };
          }
        }
        return { viewport, overflow, clipped, overlaps, metrics, stalePrompts: !!document.querySelector('.pl-prompts'),
          title: document.title, stageTitle: !!document.querySelector('#lobby-step'),
          royalLegend: [...document.querySelectorAll('.zone-map-legend [data-marker="royal"]')].some(visible),
          untranslated: document.documentElement.lang === 'en' ? [...document.querySelectorAll('.kit-console, .war-table, .raid-summary, .lobby-settings')]
            .flatMap(root => {
              const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
              const found = [];
              for (let node; (node = walker.nextNode()); ) {
                if (visible(node.parentElement) && !node.parentElement.closest('[lang]') && /[一-鿿]/.test(node.data)) found.push(node.data.trim());
              }
              return found;
            }) : [] };
      })()`);
      layoutRecords.push({ name, ...layout });
      await writeFile(resolve(out, 'layout-check.json'), JSON.stringify({ layoutRecords, errors }, null, 2));
    }
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(out, `${name}.png`), Buffer.from(data, 'base64'));
    console.log('shot', name);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: viewW, height: viewH, deviceScaleFactor: 1, mobile: viewW < 600 });
  if (verifyTuning || verifyShortEquipment || verifyRound7 || verifyRound4 || verifyRound3 || (verifyPreparation && viewH <= 550)) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const fixtureKit = verifyTuning ? 'budget-balanced-2' : verifyShortEquipment ? (process.env.DUCK_EQUIPMENT_KIT || 'budget-balanced-3')
    : verifyRound7 ? 'budget-breach-2' : verifyRound4 ? 'budget-balanced-4' : 'assault';
  if (verifyLayout) await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('duckops3d-locale', ${JSON.stringify(locale)});
    if (!localStorage.getItem('duckops3d.save.v1')) localStorage.setItem('duckops3d.save.v1', JSON.stringify({
      trainingCompleted: ${!verifyRound3}, extracts: ${verifyRound4 ? 0 : 12},
      kit: ${JSON.stringify(fixtureKit)},
      stash: ${verifyShortEquipment ? 110821700 : verifyPreparation || verifyRound3 || verifyRound4 ? 99635200 : 5000000},
      warehouse: { items: ${JSON.stringify(verifyTuning ? ['w_sniper', 'w_rifle', 'armor2']
        : ['w_rifle','w_smg','w_hk416','w_s12k','armor1','armor2','armor3','armor4'])}.map(id => ({ id, count: 2, tuned: false })),
        selected: { weapon: {id:'w_rifle', tuned:false}, armor: {id:'armor2', tuned:false} } },
      scores: Array.from({length:10}, (_,i)=>({score:1000-i,value:800,kills:2,time:90,date:i+1,outcome:'extract',kit:'assault',mapId:'island',characterId:'duck'}))
    }));
  ` });
  await send('Page.navigate', { url: source.href });
  await waitFor(`!!window.__duck && !!document.querySelector('.lobby') && !document.querySelector('.game-loading')`, 'lobby ready');
  await evaluate(`Promise.all([document.fonts.load('700 20px "DuckOps Numbers"'),document.fonts.load('400 20px "DuckOps Display"'),document.fonts.load('400 16px "DuckOps Text SC"')]).then(()=>true)`);
  await sleep(600);

  const closeDialogs = async () => {
    for (let i = 0; i < 4; i++) {
      const closed = await evaluate(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find(b => /^(关闭|Close)$/.test(b.textContent.trim())); if (!b) return false; b.click(); return true; })()`);
      if (!closed) break;
      await sleep(300);
    }
  };

  async function capturePreparation() {
    const saveKey = 'duckops3d.save.v1';
    const waitForLobby = () => waitFor("!!window.__duck && document.querySelector('.lobby')?.dataset.stage === 'home'", 'lobby');
    const openSettings = () => click("b.classList.contains('lobby-settings-trigger')");
    const prepare = () => click("b.matches('.lobby-home-actions .lobby-primary')");
    const nextStep = () => click("b.matches('.lobby-step-actions .lobby-primary')");
    const flip = (selector) => click("b.matches('" + selector + " .pl-flip-toggle')");
    const check = (expression, label) => waitFor(expression, label, 8);
    const tap = async (selector) => {
      const point = await evaluate(`(() => {
        const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);
      if (viewH <= 550) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
      }
    };

    await check("document.querySelector('.lobby-settings-trigger img')?.naturalWidth === 256", 'felt gear image');
    await shot('01-home');
    await openSettings();
    await shot('02-settings-default');
    await evaluate("document.querySelector('#master-volume').focus()");
    for (const [key, code] of [['Home', 36], ['ArrowRight', 39], ['PageUp', 33], ['PageUp', 33], ['PageUp', 33]]) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
    }
    await check("Number(document.querySelector('#master-volume').value) > 0 && Number(document.querySelector('#master-volume').value) < 100", 'master volume responds to the keyboard');
    await evaluate("document.querySelector('.settings-switches label:nth-child(2) input').click()");
    await evaluate("document.querySelector('.settings-switches input').click()");
    const preferences = await evaluate("JSON.parse(localStorage.getItem('" + saveKey + "'))");
    if (!preferences.muted || !preferences.showFps || preferences.volume === 100 || preferences.volume === undefined) {
      throw new Error('Audio and FPS preferences were not saved');
    }
    await shot('02b-settings-updated');
    await send('Page.reload');
    await waitForLobby();
    await openSettings();
    await check("document.querySelector('#master-volume')?.value === '" + preferences.volume + "' && [...document.querySelectorAll('.settings-switches input')].every(input => input.checked)", 'settings restored after reload');
    await evaluate("document.querySelector('.settings-switches input').click()");
    await closeDialogs();

    await prepare();
    await shot('05-character');
    await nextStep();
    await shot('06-equipment-front');
    await tap('.kit-inspection .pl-flip-front .pl-flip-heading h3');
    await check("document.querySelector('.kit-inspection').dataset.flipped === 'true'", 'weapon card responds to a tap');
    await sleep(180);
    await shot('06b-equipment-back');
    await flip('.kit-inspection');
    await check("document.querySelector('.kit-inspection').dataset.flipped === 'false'", 'weapon card returns to front');
    await click("b.matches('.kit-styles .kit-style-choice:last-child')");
    await evaluate("document.querySelector('#raid-budget').focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await check("document.querySelector('#raid-budget').value === document.querySelector('#raid-budget').max", 'breach budget reaches its highest tier');
    await shot('06d-maximum-loadout');
    await evaluate("document.querySelector('.kit-empty-toggle input').click()");
    await shot('06c-equipment-no-gear');

    await nextStep();
    await check("!document.querySelector('.kit-empty-toggle, .raid-summary')", 'map footer contains only the navigation actions');
    await shot('07-map-front');
    await tap('.war-table-chart .pl-flip-front .pl-flip-heading h3');
    await check("document.querySelector('.war-table-chart').dataset.flipped === 'true'", 'map card responds to a tap');
    await sleep(180);
    await shot('07b-map-boss');
    await flip('.war-table-chart');
    await check("document.querySelector('.war-table-chart').dataset.flipped === 'false'", 'map card returns to front');

    await evaluate(`(() => {
      const island = document.querySelector('[data-zone-id="island"]');
      island.focus();
      island.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    })()`);
    await check("document.querySelector('[data-zone-id=harbor]')?.getAttribute('aria-pressed') === 'true'", 'arrow keys select a zone');
    await click("b.dataset.zoneId === 'hatchery'");
    await shot('07c-hatchery-map');
    await click("b.dataset.zoneId === 'mausoleum'");
    await check("document.querySelector('.zone-board-list').scrollTop > 0", 'zone rail scrolls to selected card');
    await shot('07d-royal-map');
    await flip('.war-table-chart');
    await shot('07e-royal-boss');
    await click("b.closest('.war-table-chart .pl-page-controls') && /^(下一页|Next)$/.test(b.textContent.trim())");
    await shot('07f-royal-boss-next');
    await flip('.war-table-chart');
    await click("b.dataset.zoneId === 'island'");

    await click("b.matches('.lobby-step-actions [data-deploy]')");
    await waitFor("!document.querySelector('.lobby') && /^[0-9]+ FPS$/.test(document.querySelector('.fps-indicator')?.textContent ?? '')", 'FPS reads live in raid', 120);
    await check("window.__duck.kit.id === 'empty'", 'zero gear is used for deployment');
    await shot('08-fps-in-raid');

    await evaluate(`(() => {
      const current = JSON.parse(localStorage.getItem('${saveKey}'));
      localStorage.setItem('${saveKey}', JSON.stringify({ ...current, extracts: 0, showFps: false }));
    })()`);
    await send('Page.reload', { ignoreCache: true });
    await waitForLobby();
    await prepare();
    await nextStep();
    await nextStep();
    await click("b.classList.contains('zone-board-disclosure')");
    await check("document.querySelector('[data-zone-id=harbor]')?.disabled && !!document.querySelector('.zone-unlock')", 'locked zone condition');
    await shot('07g-locked-zone');
  }

  async function captureRound3() {
    const portrait = viewW < viewH;
    const check = (expression, label) => waitFor(expression, label, 18);
    const flip = (card) => click("b.matches('" + card + " .pl-flip-toggle')");
    const gunReady = () => check("(() => { const c = document.querySelector('.kit-weapon-3d canvas'); return !!c && c.clientHeight >= 150 && c.height === c.clientHeight && !c.getContext('webgl2')?.isContextLost(); })()", 'weapon canvas is rendering at stage size');
    const mapReady = () => check("document.querySelector('.zone-map-preview')?.dataset.preview === '3d'", 'orthographic WebGL map');

    await shot('01-home');
    await evaluate(`(() => {
      const key = 'duckops3d.save.v1';
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), trainingCompleted: true }));
    })()`);
    await send('Page.reload');
    await check("!!document.querySelector('.lobby[data-stage=home]')", 'returning player lobby');
    if (!portrait) {
      await click("b.classList.contains('lobby-settings-trigger')");
      await shot('02-settings');
      await evaluate("document.querySelector('#master-volume').focus()");
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      await evaluate("document.querySelector('.settings-switches input').click()");
      await check("(() => { const s = JSON.parse(localStorage.getItem('duckops3d.save.v1')); return s.volume === 99 && s.muted; })()", 'volume and mute remain active');
      await closeDialogs();

      await click("b.closest('.lobby-tools') && b.textContent.trim() === '背包'");
      await shot('03-warehouse');
      await click("b.textContent.trim() === '商店'");
      await shot('04-shop');
      await closeDialogs();
      await click("b.textContent.trim() === '成就'");
      await shot('04b-achievements');
      await closeDialogs();
    }

    await click("b.matches('.lobby-home-actions .lobby-primary')");
    if (!portrait) await shot('05-character');
    await click("b.matches('.lobby-step-actions .lobby-primary')");
    await gunReady();
    await shot('06-equipment');
    await flip('.kit-inspection');
    await check("document.querySelector('.kit-inspection').dataset.face === 'back' && !document.querySelector('.kit-weapon-3d canvas').getClientRects().length", 'weapon stats face shown alone');
    await shot('06b-equipment');
    await flip('.kit-inspection');
    await gunReady();
    await shot('06c-equipment-restored');

    if (!portrait) {
      await click("b.matches('.kit-style-choice:last-child')");
      await evaluate("document.querySelector('#raid-budget').focus()");
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
      await shot('06d-maximum-loadout');
    }
    await click("b.matches('.lobby-step-actions .lobby-primary')");
    await mapReady();
    await shot('07-map');
    await flip('.war-table-chart');
    await shot('07b-map-boss');
    await flip('.war-table-chart');
    await mapReady();
    await click("b.dataset.zoneId === 'hatchery'");
    await mapReady();
    await shot('07c-hatchery');
    await click("b.dataset.zoneId === 'mausoleum'");
    await mapReady();
    await shot('07d-royal-map');

    if (!portrait) {
      await click("b.dataset.zoneId === 'island'");
      await click("b.matches('.lobby-step-actions [data-deploy]')");
      await waitFor("window.__duck?.mode === 'raid' && !document.querySelector('.lobby, .deploy-loading')", 'raid is running', 100);
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))");
      await check("!!document.querySelector('.pl-overlay button[aria-pressed]')", 'pause still includes quick mute');
      await shot('09-pause');
      await evaluate(`(() => {
        const g = window.__duck;
        g.t = 95; g.finish('extract');
        const result = g.buildResult();
        result.items = Array.from({ length: 24 }, (_, i) => ({ name: '演练物资 ' + i, value: 10000 + i, icon: '📦', rarity: i % 6 }));
        result.value = 240000;
        g.onGameOver(result);
      })()`);
      await check("document.querySelectorAll('.pl-result-board .pl-loot-item').length === 10", 'full first page of loot displayed');
      await sleep(1800);
      await shot('10-results');
    }
  }

  async function captureRound4() {
    const check = (expression, label) => waitFor(expression, label, 18);
    const next = () => click("b.matches('.lobby-step-actions .lobby-primary')");
    await click("b.matches('.lobby-home-actions .lobby-primary')");
    await next();
    await check("(() => { const c = document.querySelector('.kit-weapon-3d canvas'); return !!c && c.clientHeight >= 140 && c.height === c.clientHeight && !!c.getContext('webgl2') && !c.getContext('webgl2').isContextLost(); })()", 'fitted live weapon preview');
    await shot('1072x512-配装页');

    let resized = false;
    const hasRange = "Number(document.querySelector('.kit-options-scrollbar').getAttribute('aria-valuemax')) > 20";
    if (!await evaluate(hasRange)) {
      resized = true;
      await send('Emulation.setDeviceMetricsOverride', { width: viewW, height: viewH - 82, deviceScaleFactor: 1, mobile: false });
    }
    await check(hasRange, 'scrollbar has travel when space is limited');
    const trackEnd = await evaluate(`(() => {
      const track = document.querySelector('.kit-options-scrollbar').getBoundingClientRect();
      return { x: Math.round(track.left + track.width / 2), y: Math.floor(track.bottom - 4) };
    })()`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [trackEnd] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await check("document.querySelector('.kit-options-scroll').scrollTop > 0", 'tapping the scrollbar track moves the right column');
    const tapped = await evaluate("document.querySelector('.kit-options-scroll').scrollTop");
    await evaluate("document.querySelector('.kit-options-scroll').scrollTop = 0");
    await check("document.querySelector('.kit-options-scrollbar').getAttribute('aria-valuenow') === '0'", 'reset scrollbar');
    const thumb = await evaluate(`(() => {
      const bar = document.querySelector('.kit-options-thumb').getBoundingClientRect();
      return { x: Math.round(bar.left + bar.width / 2), y: Math.round(bar.top + bar.height / 2) };
    })()`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb] });
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: thumb.x, y: thumb.y + 26 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await check("document.querySelector('.kit-options-scroll').scrollTop > 0", 'touch moves the right scrollbar');
    round4Checks.touchScrollbar = await evaluate(`({
      viewportHeight: innerHeight,
      scrollTop: document.querySelector('.kit-options-scroll').scrollTop,
      trackWidth: document.querySelector('.kit-options-scrollbar').offsetWidth
    })`);
    round4Checks.touchScrollbar.tapScrollTop = tapped;
    if (resized) {
      await send('Emulation.setDeviceMetricsOverride', { width: viewW, height: viewH, deviceScaleFactor: 1, mobile: false });
      await check("innerHeight === " + viewH, 'restore capture viewport');
    }

    await next();
    await check("document.querySelector('.zone-map-preview')?.dataset.preview === '3d' && document.querySelectorAll('.zone-board-button').length > 3", 'live map and full zone list rendered');
    await shot('1072x512-战区页');
    const reel = await evaluate(`(() => {
      const rail = document.querySelector('.zone-board-viewport');
      const list = document.querySelector('.zone-board-list');
      const button = document.querySelector('.zone-board-button');
      const track = document.querySelector('.zone-scroll-rail');
      if (!rail || !list || !button) return null;
      const pitch = button.offsetHeight + parseFloat(getComputedStyle(list).rowGap);
      const perScreen = rail.clientHeight / pitch;
      return {
        pitch, perScreen: Number(perScreen.toFixed(2)),
        scrollable: list.scrollHeight > rail.clientHeight + 1,
        hasRail: !!track, railWidth: track?.offsetWidth || 0,
        transform: list.style.transform,
      };
    })()`);
    if (!reel || !reel.scrollable) throw new Error('Zone list is not scrollable: ' + JSON.stringify(reel));
    if (!reel.hasRail || reel.railWidth < 10) throw new Error('Zone scroll rail missing or too narrow: ' + JSON.stringify(reel));
    if (reel.perScreen < 3) throw new Error('Too few zone cards per screen: ' + JSON.stringify(reel));
    round4Checks.zoneReel = reel;
    const damped = await evaluate(`(async () => {
      const rail = document.querySelector('.zone-board-viewport');
      const list = document.querySelector('.zone-board-list');
      const before = list.style.transform;
      rail.dispatchEvent(new WheelEvent('wheel', { deltaY: 260, deltaMode: 0, bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 60));
      const mid = { transform: list.style.transform, velocity: Number(rail.dataset.velocity) };
      await new Promise(r => setTimeout(r, 700));
      return { before, mid, settled: list.style.transform, velocityAfter: Number(rail.dataset.velocity) };
    })()`);
    if (damped.before === damped.mid.transform) throw new Error('Wheel did not move the zone list: ' + JSON.stringify(damped));
    if (!Number.isFinite(damped.mid.velocity) || damped.mid.velocity === 0) throw new Error('Zone list has no inertia velocity: ' + JSON.stringify(damped));
    round4Checks.zoneDamping = damped;
  }

  async function captureRound7() {
    const next = () => click("b.matches('.lobby-step-actions .lobby-primary')");
    const flip = () => click("b.matches('.kit-inspection .pl-flip-toggle')");
    const previewReady = () => waitFor(`(() => {
      const canvas = document.querySelector('.kit-weapon-3d canvas');
      const gl = canvas?.getContext('webgl2');
      return gl && !gl.isContextLost() && canvas.clientWidth > 0 && canvas.clientHeight > 0 &&
        canvas.width === canvas.clientWidth && canvas.height === canvas.clientHeight;
    })()`, 'fitted weapon canvas', 20);
    await click("b.matches('.lobby-home-actions .lobby-primary')");
    await next();
    await previewReady();
    await flip();
    await waitFor("!!document.querySelector('.kit-inspection[data-face=back] .kit-traits')?.getClientRects().length",
      'weapon details after flip', 8);
    await flip();
    await previewReady();
    const equipment = await evaluate(`(() => {
      const node = selector => document.querySelector(selector);
      const rect = selector => node(selector).getBoundingClientRect();
      const stage = rect('.kit-weapon-stage');
      const canvas = node('.kit-weapon-3d canvas');
      const face = node('.kit-inspection .pl-flip-front');
      const scroller = node('.kit-options-scroll');
      const step = node('.lobby-step-body');
      return {
        weapon: node('.kit-inspection .pl-flip-front h3').textContent,
        titleTop: rect('.kit-inspection .pl-flip-front h3').top,
        cardTop: rect('.kit-inspection').top,
        cardBottom: rect('.kit-inspection').bottom,
        categoryBottom: rect('.kit-inspection .pl-flip-front .kit-specialty').bottom,
        stageHeight: stage.height, stageTop: stage.top, stageBottom: stage.bottom,
        statsTop: rect('.kit-inspection .pl-flip-front .kit-stats').top,
        statsBottom: rect('.kit-inspection .pl-flip-front .kit-stats').bottom,
        budgetTop: rect('.kit-budget-card').top,
        feeOccurrences: (document.body.innerText.match(/装备费/g) ?? []).length,
        scrollbarHeight: node('.kit-options-scrollbar').offsetHeight,
        rightColumnHeight: node('.kit-options').offsetHeight,
        rightScrollRange: scroller.scrollHeight - scroller.clientHeight,
        customBottom: rect('.kit-custom').bottom,
        scrollerBottom: scroller.getBoundingClientRect().bottom,
        stepOverflow: step.scrollHeight - step.clientHeight,
        canvas: { width: canvas.width, height: canvas.height, display: getComputedStyle(canvas).display,
          transform: getComputedStyle(face).transform, backfaceVisibility: getComputedStyle(face).backfaceVisibility }
      };
    })()`);
    await shot('944x384-配装页');
    await next();
    await waitFor("!!document.querySelector('.zone-board-viewport')?.dataset.offset", 'zone reel', 12);
    const map = await evaluate(`(() => {
      const viewport = document.querySelector('.zone-board-viewport');
      const list = document.querySelector('.zone-board-list');
      const step = document.querySelector('.lobby-step-body');
      const css = getComputedStyle(viewport);
      const bounds = viewport.getBoundingClientRect();
      const buttons = [...list.querySelectorAll('.zone-board-button')];
      return {
        visibleButtons: buttons.filter(button => {
          const style = getComputedStyle(button);
          return button.getClientRects().length && style.display !== 'none' &&
            style.visibility === 'visible' && Number(style.opacity) > 0;
        }).length,
        fullyInViewport: buttons.filter(button => {
          const card = button.getBoundingClientRect();
          return card.top >= bounds.top && card.bottom <= bounds.bottom;
        }).length,
        listHeight: list.offsetHeight, listPosition: getComputedStyle(list).position,
        viewportHeight: viewport.clientHeight, stepScrollHeight: step.scrollHeight,
        stepClientHeight: step.clientHeight, stepOverflow: step.scrollHeight - step.clientHeight,
        contain: css.contain, maskImage: css.maskImage, webkitMaskImage: css.webkitMaskImage,
        overlayHeights: [getComputedStyle(viewport, '::before').height, getComputedStyle(viewport, '::after').height],
        offsetBefore: viewport.dataset.offset, transformBefore: list.style.transform,
        wheelPoint: { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) }
      };
    })()`);
    await shot('944x384-选区页');
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...map.wheelPoint, deltaX: 0, deltaY: 136 });
    await waitFor(`document.querySelector('.zone-board-viewport').dataset.offset !== ${JSON.stringify(map.offsetBefore)}`,
      'zone reel moves after wheel input', 10);
    Object.assign(map, await evaluate(`({
      offsetAfter: document.querySelector('.zone-board-viewport').dataset.offset,
      transformAfter: document.querySelector('.zone-board-list').style.transform,
      velocityAfter: document.querySelector('.zone-board-viewport').dataset.velocity
    })`));
    const probes = { viewport: await evaluate('({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })'), map, equipment };
    await writeFile(resolve(out, 'round7-probes.json'), JSON.stringify(probes, null, 2));
    console.log('ROUND7 PROBES', JSON.stringify(probes, null, 2));
    if (map.visibleButtons !== 7 || map.listHeight <= 200 || map.stepOverflow !== 0 ||
      map.contain.includes('paint') || map.maskImage !== 'none' || map.webkitMaskImage !== 'none' ||
      map.offsetAfter === map.offsetBefore || map.transformAfter === map.transformBefore ||
      equipment.titleTop <= equipment.cardTop + 4 || equipment.stageHeight < 96 ||
      equipment.categoryBottom >= equipment.stageTop || equipment.stageBottom >= equipment.statsTop ||
      equipment.statsBottom > equipment.cardBottom || equipment.stageBottom >= equipment.budgetTop ||
      equipment.customBottom > equipment.scrollerBottom || equipment.feeOccurrences !== 0 ||
      equipment.scrollbarHeight < equipment.rightColumnHeight * .7 || equipment.stepOverflow !== 0) {
      throw new Error('Round 7 layout probe failed. See round7-probes.json.');
    }
  }

  if (verifyTuning) {
    const check = (expression, label) => waitFor(expression, label, 12);
    const view = 'dialog[data-variant="tuning"][open]';
    const funds = () => evaluate("JSON.parse(localStorage.getItem('duckops3d.save.v1')).stash");
    const measure = () => evaluate(`(() => {
      const dialog = document.querySelector('dialog[open]');
      const body = dialog.querySelector('.lobby-dialog-content');
      const nodes = [...dialog.querySelectorAll('.weapon-tuning-mod, .armory-detail-mods button')].filter(el => el.getClientRects().length);
      const bounds = body.getBoundingClientRect();
      const canvas = dialog.querySelector('canvas');
      return { scrollHeight: body.scrollHeight, clientHeight: body.clientHeight,
        scrollWidth: body.scrollWidth, clientWidth: body.clientWidth,
        items: nodes.length, clipped: nodes.filter(el => {
          const r = el.getBoundingClientRect();
          return r.bottom > bounds.bottom + 1 || r.top < bounds.top - 1 || r.right > bounds.right + 1;
        }).length, canvas: canvas ? [canvas.clientWidth, canvas.clientHeight] : null };
    })()`);
    await click("b.matches('.lobby-home-actions .lobby-primary')");
    await click("b.matches('.lobby-step-actions .lobby-primary')");
    await click("b.matches('.kit-inspection .pl-flip-toggle')");
    await click("b.matches('.kit-traits button')");
    await check(`!!document.querySelector('${view} .weapon-tuning-gun canvas')`, 'tuning from equipment');
    const equipmentTuning = await measure();
    await click("b.matches('dialog[open] .lobby-dialog-heading button')");
    await click("b.matches('.lobby-tools button[aria-haspopup=dialog]') && b.textContent.includes('背包')");
    await check("!!document.querySelector('dialog[data-variant=armory][open] .armory-owned-page')", 'armory');
    await evaluate("document.querySelector('dialog[open] .armory-details summary').click()");
    const armory = await measure();
    await shot('944x361-军械库');
    await click("b.matches('dialog[open] .armory-detail-stats button')");
    await check(`!!document.querySelector('${view} .weapon-tuning-gun canvas')`, 'tuning from armory');
    const sniperTuning = await measure();
    const before = await funds();
    const mod = '.weapon-tuning-mod[data-mod="mag"]';
    const displayedPrice = await evaluate(`Number(document.querySelector('${mod} .font-num').textContent.replace(/[^0-9]/g, ''))`);
    await click(`b.matches('${mod} button')`);
    await check(`document.querySelector('${mod}').dataset.installed === 'true'`, 'magazine installed');
    const after = await funds();
    await shot('944x361-武器改装');
    await click(`b.matches('${mod} button')`);
    await check(`document.querySelector('${mod}').dataset.installed === 'false'`, 'magazine removed');
    await click(`b.matches('${mod} button')`);
    await click("b.matches('.weapon-tuning-summary button')");
    await check(`document.querySelector('${mod}').dataset.installed === 'false'`, 'mods reset');
    const finalFunds = await funds();
    const probes = { equipmentTuning, armory, sniperTuning, displayedPrice, before, after, finalFunds };
    await writeFile(resolve(out, 'tuning-layout.json'), JSON.stringify(probes, null, 2));
    console.log('TUNING UI', JSON.stringify(probes));
    if ([equipmentTuning, armory, sniperTuning].some(area => area.clipped || area.scrollHeight !== area.clientHeight || area.scrollWidth !== area.clientWidth)
      || sniperTuning.items !== 7 || !sniperTuning.canvas?.every(value => value > 0)
      || displayedPrice !== 15900 || before - after !== displayedPrice || after - finalFunds !== displayedPrice) {
      throw new Error('Weapon tuning UI verification failed.');
    }
  } else if (verifyShortEquipment) {
    await click("b.matches('.lobby-home-actions .lobby-primary')");
    await click("b.matches('.lobby-step-actions .lobby-primary')");
    await waitFor(`(() => {
      const canvas = document.querySelector('.kit-weapon-3d canvas');
      const gl = canvas?.getContext('webgl2');
      return gl && !gl.isContextLost() && canvas.clientHeight > 0 && canvas.height === canvas.clientHeight;
    })()`, 'short equipment preview', 20);
    await shot('944x361-配装页');
  } else if (verifyRound7) {
    await captureRound7();
  } else if (verifyRound4) {
    await captureRound4();
  } else if (verifyRound3) {
    await captureRound3();
  } else if (verifyPreparation) {
    await capturePreparation();
  } else {
  // 载入画面在首帧就绪后会被卸载，这里按同样的结构临时挂一份用于截图检查。
  await evaluate(`(() => {
    const art = document.createElement('div');
    art.className = 'game-loading';
    art.id = 'capture-loading';
    art.innerHTML = '<div class="game-loading-art"><img src="/src/assets/plush-cover.webp" alt=""><span class="game-loading-wordmark" lang="en">DUCKOPS</span></div><div class="game-loading-label">正在载入行动</div>';
    // 挂到 .plush-ui 作用域里，主题层才会生效（真实渲染路径就在根节点内）。
    (document.querySelector('.plush-ui') || document.body).append(art);
    return true;
  })()`);
  await sleep(500);
  await shot('00-loading');
  await evaluate(`document.getElementById('capture-loading')?.remove()`);

  await shot('01-home');

  await click(`b.textContent.includes('背包')`);
  await waitFor(`!!document.querySelector('dialog[open]')`, 'warehouse dialog');
  await shot('02-warehouse');
  if (verifyLayout) {
    await evaluate("document.querySelector('dialog[open] .armory-details summary')?.click()");
    await shot('02b-warehouse-detail');
    await click("b.textContent.trim() === '药品与投掷物'");
    await shot('02c-supplies');
    await click("b.textContent.trim() === '角色强化'");
    await shot('02d-upgrades');
  }
  await closeDialogs();

  await click("b.classList.contains('lobby-settings-trigger')");
  await waitFor(`!!document.querySelector('dialog[open]')`, 'settings dialog');
  await shot('03-settings');
  if (verifyLayout) {
    await click("b.textContent.trim() === '本地排行榜'");
    await shot('03b-lobby-scores');
    await click("b.closest('dialog[open]') && b.textContent.trim() === '关闭'");
    await click("b.textContent.trim() === '隐私政策'");
    await waitFor("document.querySelector('dialog[open] iframe')?.srcdoc.includes('《小鸭特攻》')", 'updated privacy policy');
    await shot('03c-privacy');
    await click("b.closest('dialog[open]') && b.textContent.trim() === '下一页'");
    await shot('03d-privacy-next');
    await click("b.closest('dialog[open]') && b.textContent.trim() === '关闭'");
  }
  await click(`b.textContent.includes('操作与规则')`);
  await sleep(400);
  await shot('04-help');
  await closeDialogs();

  await click(`b.textContent.trim() === '成就'`);
  await waitFor(`!!document.querySelector('dialog[open]')`, 'achievements dialog');
  await sleep(600);
  await shot('04b-achievements');
  if (verifyLayout) await waitFor(
    "document.querySelectorAll('.pl-achievement-icon').length === 8 && [...document.querySelectorAll('.pl-achievement-icon')].every(img => img.complete && img.naturalWidth > 0)",
    'all eight achievement images', 8);
  await closeDialogs();

  await click(`b.textContent.trim() === '正式行动' || b.textContent.includes('准备出击')`);
  await waitFor(`document.querySelector('.lobby')?.getAttribute('data-stage') === 'character'`, 'character step');
  await sleep(500);
  await shot('05-character');

  await click(`b.textContent.includes('下一步：选择装备')`);
  await waitFor(`document.querySelector('.lobby')?.getAttribute('data-stage') === 'equipment'`, 'equipment step');
  await sleep(700);
  if (verifyLayout) await waitFor("document.querySelectorAll('.kit-custom .lobby-button').length === 2", 'two custom loadout actions', 8);
  await shot('06-equipment');
  if (verifyLayout) {
    await click("b.textContent.trim() === '自定义配装'");
    await shot('06b-custom-loadout');
    await evaluate("document.querySelector('dialog[open] .armory-details summary')?.click()");
    await shot('06c-custom-detail');
    await closeDialogs();
  }

  await click(`b.textContent.includes('下一步：选择战区')`);
  await waitFor(`document.querySelector('.lobby')?.getAttribute('data-stage') === 'map'`, 'map step');
  await sleep(900);
  await shot('07-map');
  if (verifyLayout) {
    await click("b.dataset.zoneId === 'hatchery'");
    await shot('07a-hatchery');
    await click("b.dataset.zoneId === 'mausoleum'");
    await shot('07b-royal-map');
    await click("b.dataset.zoneId === 'island'");
  }

  await click(`b.hasAttribute('data-deploy')`);
  await waitFor(`!!document.querySelector('.deploy-loading')`, 'deploy splash', 60);
  await sleep(700);
  await shot('07b-deploy');
  await waitFor(`window.__duck?.mode && !document.querySelector('.lobby') && !document.querySelector('.deploy-loading')`, 'raid entered', 400);
  await sleep(900);
  await shot('08-hud');

  await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true })); return true; })()`);
  await sleep(500);
  await shot('09-pause');
  if (verifyLayout) {
    await click("b.textContent.includes('放弃行动 ·')");
    await shot('09b-pause-quit-confirm');
    await click("b.closest('dialog[open]') && b.textContent.trim() === '取消'");
    await click("b.textContent.trim() === '重新部署'");
    await shot('09c-pause-restart-confirm');
    await click("b.closest('dialog[open]') && b.textContent.trim() === '取消'");
  }
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))`);
  await sleep(400);

  if (verifyLayout) {
    await evaluate(`(() => {
      const g = window.__duck;
      g.t = 95; g.finish('extract');
      const r = g.buildResult();
      r.items = Array.from({ length: 24 }, (_,i)=>({name:'演练物资 '+i,value:10000+i,icon:'📦',rarity:i%6}));
      r.value = 240000;
      g.onGameOver(r);
    })()`);
  } else await evaluate(`(() => {
    const g = window.__duck, p = g.player, z = g.extracts && g.extracts[0];
    if (!z) return false;
    p.x = z.x; p.y = z.y; g.cam.x = p.x; g.cam.y = p.y; g.cam.sx = 0; g.cam.sy = 0;
    g.exZone = z; g.exProg = 5.6;
    return true;
  })()`);
  await waitFor(`!document.querySelector('.lobby') && [...document.querySelectorAll('button')].some(b => /再次部署|再练一次|返回大厅/.test(b.textContent))`, 'results screen', 400);
  await sleep(1800);
  await shot('10-results');
  if (verifyLayout) {
    await click("b.closest('.pl-result-inventory') && b.textContent.trim() === '下一页'");
    await shot('10b-results-next');
    await click("b.textContent.trim() === '本地排行榜'");
    await shot('10c-result-scores');
    await click("b.textContent.trim() === '返回结算'");
  }

  // 回到大厅，补截商店与武器博物馆（这两处也有 3D 展台）。
  // 先在商店买一把武器，博物馆才有藏品可看。
  await click(`b.textContent.includes('返回大厅')`);
  await waitFor(`!!document.querySelector('.lobby') && document.querySelector('.lobby')?.getAttribute('data-stage') === 'home'`, 'back to lobby', 200);
  await sleep(800);
  await click(`b.textContent.includes('背包')`);
  await waitFor(`!!document.querySelector('dialog[open]')`, 'warehouse dialog again');
  await click(`b.textContent.trim() === '商店'`);
  await sleep(1000);
  await shot('12-shop');
  if (verifyLayout) {
    await click("b.closest('.shop-list-panel') && b.textContent.trim() === '下一页'");
    await shot('12b-shop-next');
    await click("b.closest('.armory-shop-filters') && b.textContent.trim() === '武器'");
  }
  await click(`b.getAttribute('aria-label')?.startsWith('购买')`);
  await sleep(700);
  await closeDialogs();
  await sleep(400);
  await click(`b.textContent.includes('武器博物馆')`);
  await sleep(1600);
  await shot('11-museum');
  await click(`b.textContent.trim() === '改装'`);
  await sleep(900);
  await shot('11b-museum-tuning');
  await click(`b.textContent.trim() === '概览'`);
  await sleep(500);
  await click(`b.textContent.includes('试射')`);
  await sleep(1600);
  await shot('13-trial');
  await closeDialogs();
  }

  if (verifyLayout && !verifyRound7 && !verifyShortEquipment && !verifyTuning) {
    const legendStates = verifyRound3 ? ['07-map', '07c-hatchery', '07d-royal-map'] : verifyPreparation ? ['07-map-front', '07c-hatchery-map', '07d-royal-map'] : ['07-map', '07a-hatchery', '07b-royal-map'];
    const mapLegendOk = verifyRound4 || legendStates.every((name, index) => {
      const record = layoutRecords.find(r => r.name === name);
      return record ? record.royalLegend === (index === 2) : only.size > 0;
    });
    await writeFile(resolve(out, 'layout-check.json'), JSON.stringify({ layoutRecords, mapLegendOk, errors, ...(verifyRound4 ? { round4Checks } : {}) }, null, 2));
    const invalid = layoutRecords.filter(r => r.overflow.length || r.clipped.length || r.overlaps.length || r.stalePrompts || r.stageTitle || r.untranslated.length || r.title !== expectedTitle);
    if (verifyRound3) {
      for (const record of layoutRecords) {
        const { zoneCards, preview, detailRows, budgetNoteHeights, home, muteInLobby } = record.metrics;
        const portrait = record.viewport.width < record.viewport.height;
        if (muteInLobby ||
          (zoneCards && (zoneCards.full < (portrait ? 2 : 3) || zoneCards.partial || zoneCards.width <= zoneCards.height || zoneCards.radius !== '17px')) ||
          (preview && (preview.mode !== 'fade' || preview.transform !== 'none' || preview.backface !== 'visible' || preview.height < 150)) ||
          (detailRows?.some(row => row.height < 26 || parseFloat(row.paddingTop) < 4 || parseFloat(row.paddingBottom) < 4 || row.separator !== '1px' || row.columnGap < 4)) ||
          (budgetNoteHeights?.some(height => height < 20)) ||
          (portrait && home && (home.columns.split(' ').length !== 2 || home.top < viewH * .75 || home.heights.some(height => height !== 40)))) {
          if (!invalid.includes(record)) invalid.push(record);
        }
      }
    }
    if (verifyRound4) {
      for (const record of layoutRecords) {
        const { map, zoneCards, loadout, preview } = record.metrics;
        if ((map && (map.fraction < .54 || map.fraction > .57 || map.safeBottom < 12 || map.choiceCenterOffset > 10
          || map.choiceWidthFraction < .95 || !/^(返回开始行动|BackStart Raid)$/.test(map.footer))) ||
          (zoneCards && (zoneCards.full !== 1 || zoneCards.partial > 0)) ||
          (loadout && (loadout.barWidth < 8 || loadout.rightGap > 1 || loadout.barHeight < loadout.columnHeight - 2
          || loadout.budgetGap < 8 || !loadout.feeInHeader || !loadout.fee)) ||
          !preview || preview.mode !== 'fade' || preview.transform !== 'none') {
          if (!invalid.includes(record)) invalid.push(record);
        }
      }
    }
    if (invalid.length || !mapLegendOk) {
      console.error('LAYOUT CHECK:', JSON.stringify({ invalid, mapLegendOk }));
      process.exitCode = 1;
    }
  }
  if (errors.length) {
    console.error('PAGE ERRORS:', errors.slice(0, 12));
    process.exitCode = 1;
  }
} finally {
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 12));
  ws?.close();
  try { execSync(`taskkill /PID ${chrome.pid} /T /F`, { stdio: 'ignore' }); } catch { chrome.kill(); }
}
