import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { publishSessionIdentity } from '@/lib/identitySession';
import {
  applyProfileUpdate,
  getIdentityCapabilities,
  syncSessionUser,
  type IdentityUser,
  type ProfileFields,
  type SessionResponse,
} from '@/lib/identity';
import {
  claimAccount as claimAccountRequest,
  getUserInfo,
  logout as logoutRequest,
  startGuestSession,
  updateUserInfo,
} from '@/services/api';

type AuthStatus = 'loading' | 'guest' | 'authenticated';

interface AuthContextValue extends ReturnType<typeof getIdentityCapabilities> {
  status: AuthStatus;
  user: IdentityUser | null;
  refresh: (force?: boolean) => Promise<IdentityUser | null>;
  signOut: () => Promise<void>;
  loadProfile: (userId: number, signal: AbortSignal) => Promise<void>;
  saveProfile: (userId: number, profile: ProfileFields) => Promise<void>;
  claimIdentity: typeof claimAccountRequest;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let sessionBootstrap: Promise<SessionResponse> | null = null;

function loadIdentity(force = false) {
  if (force || !sessionBootstrap) {
    const request = startGuestSession().finally(() => {
      if (sessionBootstrap === request) sessionBootstrap = null;
    });
    sessionBootstrap = request;
  }
  return sessionBootstrap;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<IdentityUser | null>(null);
  const refreshVersion = useRef(0);

  const refresh = useCallback(async (force = false) => {
    const version = ++refreshVersion.current;
    let nextUser: IdentityUser | null = null;
    try {
      const session = await loadIdentity(force);
      if (session.authenticated) nextUser = session.user;
    } catch (error) {
      console.error('建立访问身份失败:', error);
    }
    if (version !== refreshVersion.current) return null;
    setUser((current) => syncSessionUser(current, nextUser));
    setLoading(false);
    return nextUser;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const userId = user?.id;
  const role = user?.role;
  useLayoutEffect(() => {
    publishSessionIdentity(userId !== undefined && role !== undefined ? { id: userId, role } : null);
  }, [userId, role]);

  const signOut = useCallback(async () => {
    try {
      await logoutRequest();
    } catch (error) {
      console.error('退出管理员账号失败:', error);
    }
    await refresh(true);
  }, [refresh]);

  const loadProfile = useCallback(async (userId: number, signal: AbortSignal) => {
    const { data } = await getUserInfo(signal);
    if (signal.aborted || data.id !== userId) return;
    setUser((current) => current?.id === userId ? syncSessionUser(current, data) : current);
  }, []);

  const saveProfile = useCallback(async (userId: number, profile: ProfileFields) => {
    const { data } = await updateUserInfo(profile);
    setUser((current) => applyProfileUpdate(current, userId, data));
  }, []);

  const claimIdentity = useCallback<typeof claimAccountRequest>(async (payload) => {
    const result = await claimAccountRequest(payload);
    if (result.success) {
      setUser((current) => current?.id === result.user.id ? syncSessionUser(current, result.user) : current);
    }
    return result;
  }, []);

  const status: AuthStatus = loading ? 'loading' : user ? 'authenticated' : 'guest';
  const value = useMemo(
    () => ({ status, user, ...getIdentityCapabilities(user), refresh, signOut, loadProfile, saveProfile, claimIdentity }),
    [status, user, refresh, signOut, loadProfile, saveProfile, claimIdentity],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
