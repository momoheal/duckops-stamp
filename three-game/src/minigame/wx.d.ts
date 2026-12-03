// Minimal typings for the WeChat mini game runtime used by this port.
interface WxTouch {
  identifier: number;
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
}

interface WxTouchEvent {
  touches: WxTouch[];
  changedTouches: WxTouch[];
  timeStamp: number;
}

interface WxMiniGame {
  createCanvas(): HTMLCanvasElement;
  createImage(): HTMLImageElement;
  createWebAudioContext(): AudioContext;
  getSystemInfoSync(): { windowWidth: number; windowHeight: number; pixelRatio: number; platform: string };
  getWindowInfo?(): { windowWidth: number; windowHeight: number; pixelRatio: number };
  setStorageSync(key: string, value: unknown): void;
  getStorageSync<T = unknown>(key: string): T;
  removeStorageSync(key: string): void;
  onTouchStart(cb: (e: WxTouchEvent) => void): void;
  onTouchMove(cb: (e: WxTouchEvent) => void): void;
  onTouchEnd(cb: (e: WxTouchEvent) => void): void;
  onTouchCancel(cb: (e: WxTouchEvent) => void): void;
  onShow(cb: () => void): void;
  onHide(cb: () => void): void;
  // 真机运行时错误钩子：老基础库可能没有，必须可选调用
  onError?(cb: (err: string) => void): void;
  onUnhandledRejection?(cb: (res: { reason: unknown; promise: Promise<unknown> }) => void): void;
  showToast(opts: { title: string; icon?: 'success' | 'error' | 'none'; duration?: number }): void;
  vibrateShort?(opts?: { type?: 'light' | 'medium' | 'heavy' }): void;
  triggerGC?(): void;
}

declare const wx: WxMiniGame;
