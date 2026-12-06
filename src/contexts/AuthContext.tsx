import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AuthUser, LanguageCode } from '../types';

interface BinRealtimeEventPayload {
  binId?: string;
  emptied?: boolean;
  category?: string;
  capacity?: number;
  capacitySource?: string;
  sensorStatus?: string;
  timestamp: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  realtimeTick: number;
  unreadNotifCount: number;
  lastBinEvent: BinRealtimeEventPayload | null;
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  setAuthenticatedSession: (user: AuthUser, token?: string) => void;
  refreshUser: () => Promise<void>;
  refreshNotifCount: () => Promise<void>;
  logout: () => Promise<void>;
  syncLanguagePreference: (lang: LanguageCode) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  isLoading: true,
  realtimeTick: 0,
  unreadNotifCount: 0,
  lastBinEvent: null,
  authFetch: (input, init) => fetch(input, init),
  setAuthenticatedSession: () => {},
  refreshUser: async () => {},
  refreshNotifCount: async () => {},
  logout: async () => {},
  syncLanguagePreference: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [realtimeTick, setRealtimeTick] = useState<number>(0);
  const [unreadNotifCount, setUnreadNotifCount] = useState<number>(0);
  const [lastBinEvent, setLastBinEvent] = useState<BinRealtimeEventPayload | null>(null);

  const tokenRef = useRef<string | null>(null);
  const hasUserRef = useRef<boolean>(false);
  hasUserRef.current = Boolean(user);

  const authFetch = useCallback(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers || {});
    if (tokenRef.current && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    headers.set('X-Requested-With', 'SmartWasteAI');
    const response = await fetch(input, {
      ...init,
      headers,
      credentials: 'include',
    });

    if (response.status === 401) {
      const reqUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.pathname
            : input.url;
      const isPublicAuthCheck =
        reqUrl.includes('/api/auth/login') ||
        reqUrl.includes('/api/auth/register') ||
        reqUrl.includes('/api/auth/collector-register') ||
        reqUrl.includes('/api/auth/collector-application-status') ||
        reqUrl.includes('/api/auth/bootstrap-admin') ||
        reqUrl.includes('/api/auth/me');
      if (!isPublicAuthCheck && (hasUserRef.current || tokenRef.current)) {
        tokenRef.current = null;
        setUser(null);
        setUnreadNotifCount(0);
      }
    }

    return response;
  }, []);

  const refreshNotifCount = useCallback(async () => {
    try {
      const res = await authFetch('/api/notifications/summary');
      if (res.ok) {
        const data = await res.json();
        setUnreadNotifCount(Number(data?.summary?.unread || 0));
      } else {
        setUnreadNotifCount(0);
      }
    } catch {
      setUnreadNotifCount(0);
    }
  }, [authFetch]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await authFetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setUser(data.user);
        } else {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    refreshNotifCount();
  }, [user?.id, refreshNotifCount]);

  useEffect(() => {
    const tokenQuery = tokenRef.current ? `?token=${encodeURIComponent(tokenRef.current)}` : '';
    const source = new EventSource(`/api/events${tokenQuery}`, { withCredentials: true });

    const bump = () => setRealtimeTick((prev) => prev + 1);
    const bumpNotif = () => {
      setRealtimeTick((prev) => prev + 1);
      refreshNotifCount();
    };
    const handleBinUpdated = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data || '{}');
        setLastBinEvent({ ...parsed, timestamp: parsed.timestamp || Date.now() });
      } catch {
        // safe fallback
      }
      setRealtimeTick((prev) => prev + 1);
    };

    source.addEventListener('connected', bump);
    source.addEventListener('bin:updated', handleBinUpdated);
    source.addEventListener('notification:new', bumpNotif);
    source.addEventListener('notification:updated', bumpNotif);
    source.addEventListener('assignment:updated', bumpNotif);
    source.addEventListener('collection:completed', bumpNotif);
    source.addEventListener('classification:created', bump);
    source.addEventListener('complaint:updated', bumpNotif);
    source.addEventListener('collector:availability', bump);
    source.addEventListener('collector_application:created', bumpNotif);
    source.addEventListener('collector_application:updated', bumpNotif);
    source.addEventListener('admin:updated', bump);

    return () => {
      source.close();
    };
  }, [user?.id, refreshNotifCount]);

  const setAuthenticatedSession = useCallback((loggedUser: AuthUser, token?: string) => {
    if (token) {
      tokenRef.current = token;
    }
    setUser(loggedUser);
    setIsLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // safe cleanup
    }
    tokenRef.current = null;
    setUser(null);
    setUnreadNotifCount(0);
  }, [authFetch]);

  const syncLanguagePreference = useCallback(
    async (lang: LanguageCode) => {
      if (!user) return;
      try {
        await authFetch('/api/auth/language', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language: lang }),
        });
      } catch {
        // non-blocking
      }
    },
    [user, authFetch]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        realtimeTick,
        unreadNotifCount,
        lastBinEvent,
        authFetch,
        setAuthenticatedSession,
        refreshUser,
        refreshNotifCount,
        logout,
        syncLanguagePreference,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
