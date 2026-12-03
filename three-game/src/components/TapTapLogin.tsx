import { useEffect, useRef, useState } from 'react';
import desktopButton from '../assets/taptap-login-desktop.svg';
import mobileButton from '../assets/taptap-login-mobile.svg';
import { checkTapTapSession, loginWithTapTap, type TapTapSession } from '../game/taptap-login';

export function useTapTapLogin() {
  const [session, setSession] = useState<TapTapSession | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    if (!session) return;
    let checking = false;
    let active = true;
    const expire = () => {
      setSession(null);
      setError('TapTap 登录已失效，请重新登录。');
    };
    const check = async () => {
      if (document.hidden || checking) return;
      checking = true;
      try {
        if (await checkTapTapSession(session)) {
          if (active) setError('');
        } else if (active) expire();
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : '登录状态检查失败，请重试。');
      } finally {
        checking = false;
      }
    };
    const expiryTimer = window.setTimeout(expire, Math.max(0, session.expiresAt - Date.now()));
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      window.clearTimeout(expiryTimer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [session]);

  const signIn = async () => {
    if (pending.current) return;
    pending.current = true;
    setSession(null);
    setError('');
    setBusy(true);
    try {
      setSession(await loginWithTapTap());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'TapTap 登录失败，请重试。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return { session, busy, error, signIn };
}

export function TapTapLogin({ login }: { login: ReturnType<typeof useTapTapLogin> }) {
  const { session, busy, error, signIn } = login;
  return (
    <section aria-label="TapTap 账号" className="flex max-w-full flex-col items-start gap-1.5 landscape:me-3">
      {(!session || error) && (
        <button type="button" aria-label="TapTap 登录" className="max-w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4"
          disabled={busy} onClick={signIn}>
          <picture>
            <source media="(pointer: fine) and (min-width: 1024px)" srcSet={desktopButton} />
            <img className="block h-auto w-[min(270px,38vw)] max-w-full portrait:w-[min(270px,100%)]" src={mobileButton} alt="" />
          </picture>
        </button>
      )}
      <div role="status" className="max-w-[16rem] text-sm text-white">
        {(busy || error || session) && <span className="block rounded bg-black/80 px-2 py-1">
          {busy ? '正在登录 TapTap…' : error || '已登录 TapTap'}
        </span>}
      </div>
    </section>
  );
}
