import React, { useCallback, useEffect, useState } from 'react';
import { dataApi, UNAUTHORIZED_EVENT } from '../services/apiClient';
import { BrandMark } from './ui/BrandMark';

/**
 * Gates the whole panel behind the single admin session.
 * Sits outside the data store so nothing loads before the session is known.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'anon' | 'authed'>('checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkSession = useCallback(async () => {
    try {
      await dataApi.me();
      setStatus('authed');
    } catch {
      setStatus('anon');
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    const onUnauthorized = () => setStatus('anon');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      await dataApi.login(email.trim(), password);
      setPassword('');
      setStatus('authed');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'checking') {
    return (
      <div className="min-h-dvh w-full bg-[#ECE9F7] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <BrandMark />
          <span className="text-sm font-semibold text-[#7C7591]">جارٍ التحقق من الجلسة…</span>
        </div>
      </div>
    );
  }

  if (status === 'anon') {
    return (
      <div className="min-h-dvh w-full bg-[#ECE9F7] flex items-center justify-center p-4">
        <form
          onSubmit={onSubmit}
          className="w-full max-w-[400px] bg-white rounded-3xl border border-[#ECE9F6] shadow-xl p-6 space-y-5"
        >
          <div className="flex flex-col items-center gap-2">
            <BrandMark />
            <p className="text-sm text-[#7C7591] font-semibold">لوحة الإدارة</p>
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEE2E2] border border-[#FECACA] px-3 py-2 text-sm font-bold text-[#DC2626]">
              {error}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-[#524C63]">البريد الإلكتروني أو اسم المستخدم</span>
            <input
              type="text"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              dir="ltr"
              className="w-full h-12 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-3.5 text-sm text-[#1A1625] focus:outline-none focus:border-[#6D28D9]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-[#524C63]">كلمة المرور</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              dir="ltr"
              className="w-full h-12 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-3.5 text-sm text-[#1A1625] focus:outline-none focus:border-[#6D28D9]"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl bg-[#6D28D9] text-white text-sm font-extrabold disabled:opacity-60"
          >
            {submitting ? 'جارٍ الدخول…' : 'دخول'}
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
