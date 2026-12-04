import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { clearHubListCache } from '@/lib/hubListCache';
import {
  logout as logoutRequest,
  startGuestSession,
  type SessionResponse,
  type SessionUser,
} from '@/services/api';

type AuthStatus = 'loading' | 'guest' | 'authenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: SessionUser | null;
  isGuest: boolean;
  isAdmin: boolean;
  refresh: (force?: boolean) => Promise<SessionUser | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let sessionBootstrap: Promise<SessionResponse> | null = null;

function loadIdentity(force = false) {
  if (force) sessionBootstrap = null;
  if (!sessionBootstrap) {
    sessionBootstrap = (async () => startGuestSession())().catch((error) => {
      sessionBootstrap = null;
      throw error;
    });
  }
  return sessionBootstrap;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);

  const refresh = useCallback(async (force = false) => {
    try {
      const session = await loadIdentity(force);
      if (session.authenticated && session.user) {
        setUser(session.user);
        setStatus('authenticated');
        return session.user;
      }
    } catch (error) {
      console.error('建立访问身份失败:', error);
    }
    setUser(null);
    setStatus('guest');
    return null;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 换人或登录状态变化时，列表缓存里的「已赞/已收藏」就不可信了
  useEffect(() => {
    clearHubListCache();
  }, [user?.id, user?.role]);

  const signOut = useCallback(async () => {
    try {
      await logoutRequest();
    } catch (error) {
      console.error('退出管理员账号失败:', error);
    }
    await refresh(true);
  }, [refresh]);

  const isGuest = user?.role === 'guest';
  const isAdmin = user?.role === 'admin';
  const value = useMemo(
    () => ({ status, user, isGuest, isAdmin, refresh, signOut }),
    [status, user, isGuest, isAdmin, refresh, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
