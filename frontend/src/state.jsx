import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { loadSession, saveSession, api } from './api.js';
import { DEFAULT_CURRENCIES } from './currencies.js';

/* ============================== Auth ============================== */

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => loadSession());

  useEffect(() => {
    const onSession = (e) => setSession(e.detail);
    window.addEventListener('xcrow:session', onSession);
    return () => window.removeEventListener('xcrow:session', onSession);
  }, []);

  const accept = useCallback((data) => {
    const next = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
    };
    saveSession(next);
    setSession(next);
    return next;
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api.post('/api/auth/login', { email, password });
    if (data.twoFactorRequired) return data;
    accept(data);
    return data;
  }, [accept]);

  const verifyTwoFactor = useCallback(async (challengeId, code) => {
    const data = await api.post('/api/auth/2fa', { challengeId, code });
    return accept(data);
  }, [accept]);

  const register = useCallback(async (name, email, password) => (
    api.post('/api/auth/register', { name, email, password })
  ), []);

  const verifyEmail = useCallback(async (email, code) => {
    const data = await api.post('/api/auth/verify-email', { email, code });
    return accept(data);
  }, [accept]);

  const logout = useCallback(async () => {
    const current = loadSession();
    if (current?.refreshToken) {
      try {
        await api.post('/api/auth/logout', { refreshToken: current.refreshToken });
      } catch {
        /* best effort */
      }
    }
    saveSession(null);
    setSession(null);
  }, []);

  const setUser = useCallback((user) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, user };
      saveSession(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({
    session,
    user: session?.user || null,
    isAuthed: !!session?.accessToken,
    login,
    verifyTwoFactor,
    register,
    verifyEmail,
    logout,
    setUser,
  }), [session, login, verifyTwoFactor, register, verifyEmail, logout, setUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/* ============================ Currencies ============================ */

const CurrenciesContext = createContext(null);

export function CurrenciesProvider({ children }) {
  const [currencies, setCurrencies] = useState(DEFAULT_CURRENCIES);
  const [note, setNote] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get('/api/currencies')
      .then((data) => {
        if (!alive) return;
        if (data.currencies?.length) setCurrencies(data.currencies);
        setNote(data.note || '');
      })
      .catch(() => {})
      .finally(() => alive && setLoaded(true));
    return () => { alive = false; };
  }, []);

  const byCode = useMemo(() => {
    const map = {};
    for (const c of currencies) map[c.code] = c;
    return map;
  }, [currencies]);

  const value = useMemo(() => ({ currencies, byCode, note, loaded }), [currencies, byCode, note, loaded]);
  return <CurrenciesContext.Provider value={value}>{children}</CurrenciesContext.Provider>;
}

export function useCurrencies() {
  const ctx = useContext(CurrenciesContext);
  if (!ctx) throw new Error('useCurrencies must be used inside CurrenciesProvider');
  return ctx;
}

/* ============================== Toasts ============================== */

const ToastContext = createContext(null);
let toastSeq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((type, title, message, ttl = 4600) => {
    const id = ++toastSeq;
    setToasts((list) => [...list.slice(-3), { id, type, title, message }]);
    if (ttl) window.setTimeout(() => dismiss(id), ttl);
    return id;
  }, [dismiss]);

  const toast = useMemo(() => ({
    success: (title, message) => push('success', title, message),
    error: (title, message) => push('error', title, message),
    info: (title, message) => push('info', title, message),
    dismiss,
  }), [push, dismiss]);

  return (
    <ToastContext.Provider value={{ toast, toasts, dismiss }}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx.toast;
}

export function useToastState() {
  return useContext(ToastContext);
}

/* ============================= Realtime ============================= */

const RealtimeContext = createContext(null);

export function RealtimeProvider({ children }) {
  const { session } = useAuth();
  const listeners = useRef(new Set());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const token = session?.accessToken;
    if (!token) return undefined;
    let source;
    let retry;
    let closed = false;

    const connect = () => {
      source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
      source.onopen = () => setConnected(true);
      source.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          listeners.current.forEach((fn) => fn(payload));
        } catch {
          /* ignore malformed frames */
        }
      };
      source.onerror = () => {
        setConnected(false);
        source.close();
        if (!closed) retry = window.setTimeout(connect, 3500);
      };
    };

    connect();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      source?.close();
      setConnected(false);
    };
  }, [session?.accessToken]);

  const subscribe = useCallback((fn) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);

  return (
    <RealtimeContext.Provider value={{ subscribe, connected }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext) || { subscribe: () => () => {}, connected: false };
}

export function useRealtimeEvent(handler) {
  const { subscribe } = useRealtime();
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => subscribe((event) => ref.current?.(event)), [subscribe]);
}
