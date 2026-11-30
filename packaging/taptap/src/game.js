/* TapTap Mini Game bootstrap. Install the small browser compatibility surface
 * before loading Three.js and the shared game engine. */
(() => {
  const root = typeof GameGlobal !== 'undefined'
    ? GameGlobal
    : typeof globalThis !== 'undefined'
      ? globalThis
      : typeof global !== 'undefined'
        ? global
        : self;
  const api = root.tap || (typeof tap !== 'undefined' ? tap : undefined);
  if (!api) {
    console.error('[DuckOps] Tap Mini Game API is unavailable.');
    return;
  }
  console.info('[DuckOps] Bootstrap started.', { globalObject: typeof GameGlobal !== 'undefined' ? 'GameGlobal' : 'fallback' });
  const screenCanvas = api.createCanvas();

  const listeners = new Map();
  const windowShim = root.window || root;
  windowShim.window = windowShim;
  windowShim.devicePixelRatio = 1;
  windowShim.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  windowShim.addEventListener = (type, callback) => {
    const bucket = listeners.get(type) || new Set();
    bucket.add(callback);
    listeners.set(type, bucket);
  };
  windowShim.removeEventListener = (type, callback) => listeners.get(type)?.delete(callback);
  root.window = windowShim;
  if (!root.navigator) root.navigator = { maxTouchPoints: 1, userAgent: 'TapMiniGame' };
  if (!root.performance) root.performance = { now: () => Date.now() };
  if (!root.requestAnimationFrame) {
    root.requestAnimationFrame = (callback) => root.setTimeout(() => callback(Date.now()), 16);
  }
  if (!root.cancelAnimationFrame) root.cancelAnimationFrame = (id) => root.clearTimeout(id);
  root.document = {
    hidden: false,
    createElement(tag) {
      if (tag === 'canvas') return api.createCanvas();
      if (tag === 'img' || tag === 'image') return api.createImage();
      return { style: {}, addEventListener() {}, removeEventListener() {} };
    },
    createElementNS(_namespace, tag) {
      return this.createElement(tag);
    },
    addEventListener() {},
    removeEventListener() {},
  };
  if (!root.Image) root.Image = function TapImage() { return api.createImage(); };

  Promise.resolve()
    .then(() => import('./runtime'))
    .then(({ boot }) => boot(api, screenCanvas, root))
    .catch((error) => {
      console.error('[DuckOps] Mini Game startup failed:', error);
      try {
        const context = screenCanvas.getContext('2d');
        if (context) {
          context.fillStyle = '#101418'; context.fillRect(0, 0, screenCanvas.width, screenCanvas.height);
          context.fillStyle = '#fff0d1'; context.font = 'bold 20px sans-serif'; context.textAlign = 'center';
          context.fillText('启动失败，请查看 TapTap 调试日志', screenCanvas.width / 2, screenCanvas.height / 2);
        }
      } catch { /* The screen canvas may already be locked to a WebGL context. */ }
      try { api.showModal?.({ title: '小游戏启动失败', content: '请打开 TapTap 调试日志查看启动错误。' }); } catch { /* Optional API */ }
    });
})();
