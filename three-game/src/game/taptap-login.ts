type TapFailure = { errno?: number };
type TapLogin = {
  login(options: { timeout: number; success: (result: { code: string }) => void; fail: (error: TapFailure) => void }): void;
  checkSession(options: { success: () => void; fail: () => void }): void;
};

export type TapTapSession = { token: string; expiresAt: number };
const timeoutMs = 10_000;

function loginEndpoint(configuredUrl: string) {
  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new Error('TapTap 登录服务地址无效，请联系游戏客服。');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('TapTap 登录服务需要有效的 HTTPS 地址。');
  }
  return url;
}

function loginBridge() {
  const { tap } = globalThis as typeof globalThis & { tap?: Partial<TapLogin> };
  if (typeof tap?.login !== 'function' || typeof tap.checkSession !== 'function') {
    throw new Error('请在 TapTap 客户端打开游戏后登录。');
  }
  return tap as TapLogin;
}

function getLoginCode(tap: TapLogin) {
  return new Promise<string>((resolve, reject) => {
    const timeout = new Error('TapTap 登录超时，请重试。');
    const timer = window.setTimeout(() => reject(timeout), timeoutMs + 1000);
    tap.login({
      timeout: timeoutMs,
      success: ({ code }) => {
        window.clearTimeout(timer);
        if (code) resolve(code);
        else reject(new Error('未收到 TapTap 登录凭证，请重试。'));
      },
      fail: ({ errno }) => {
        window.clearTimeout(timer);
        const detail = typeof errno === 'number' ? `（${errno}）` : '';
        reject(new Error(`未能完成 TapTap 授权${detail}。如遇网络问题，请检查连接后重试。`));
      },
    });
  });
}

export async function checkTapTapSession(session: TapTapSession) {
  if (session.expiresAt <= Date.now()) return false;
  const tap = loginBridge();
  return new Promise<boolean>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('登录状态检查超时，请重试。')), timeoutMs);
    const finish = (valid: boolean) => {
      window.clearTimeout(timer);
      resolve(valid);
    };
    tap.checkSession({ success: () => finish(true), fail: () => finish(false) });
  });
}

export async function loginWithTapTap(): Promise<TapTapSession> {
  const tap = loginBridge();
  const endpoint = import.meta.env.VITE_TAPTAP_LOGIN_URL?.trim();
  if (!endpoint) throw new Error('TapTap 登录服务尚未配置。');
  const url = loginEndpoint(endpoint);

  for (let attempt = 0; ; attempt++) {
    // A code may have been consumed even when the response was lost.
    const code = await getLoginCode(tap);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    let result: Record<string, unknown> | null = null;
    let status = 0;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      });
      status = response.status;
      result = await response.json();
    } catch {
      // A transport failure has no status. Invalid JSON fails the response checks below.
    } finally {
      window.clearTimeout(timer);
    }
    if (status === 200 && typeof result?.token === 'string' && result.token.trim() &&
      typeof result.expiresAt === 'number' && Number.isSafeInteger(result.expiresAt) && result.expiresAt > Date.now()) {
      return { token: result.token, expiresAt: result.expiresAt };
    }
    // HTTP status is the game endpoint's contract. The numeric body codes are legacy fallbacks.
    const reportedCode = result?.errcode;
    const providerCode = typeof reportedCode === 'number' || typeof reportedCode === 'string' ? String(reportedCode) : '';
    if (status === 429 || providerCode === '1045011') throw new Error('登录请求过于频繁，请稍后重试。');
    const invalidCode = status === 401 || providerCode === '1040029' || providerCode === '40029';
    if (attempt === 0 && (invalidCode || !status || status >= 500)) {
      await new Promise((resolve) => window.setTimeout(resolve, 600));
      continue;
    }
    if (invalidCode) throw new Error('TapTap 登录凭证已失效，请重新登录。');
    if (!status || status >= 500) throw new Error('暂时无法连接 TapTap 登录服务，请稍后重试。');
    if (status === 200) throw new Error('TapTap 登录服务返回了无效会话，请稍后重试。');
    throw new Error('TapTap 登录未完成，请重试。');
  }
}
