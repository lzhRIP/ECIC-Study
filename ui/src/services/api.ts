import axios from 'axios';

import type { IdentityUser, ProfileFields, SessionResponse } from '../lib/identity.ts';
import { getErrorMessage, normalizeHttpError } from './httpError.ts';

const API_BASE_URL = '/api'; // 本地运行：由 Vite 代理转发到本机后端

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // 添加这一行
});

const guestWriteEvents = new EventTarget();
const GUEST_WRITE_REQUIRED = 'guest-write-required';

export function onGuestWriteRequired(listener: () => void): () => void {
  guestWriteEvents.addEventListener(GUEST_WRITE_REQUIRED, listener);
  return () => guestWriteEvents.removeEventListener(GUEST_WRITE_REQUIRED, listener);
}

function emitGuestWriteRequired() {
  guestWriteEvents.dispatchEvent(new Event(GUEST_WRITE_REQUIRED));
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (normalizeHttpError(error).kind === 'guest_write') {
      emitGuestWriteRequired();
    }
    return Promise.reject(error);
  },
);

// 「记住账号」在本机浏览器里保存的登录偏好（不保存密码，仅当前设备）。
const SAVED_LOGIN_KEY = 'ecic.saved-login';

export interface SavedLogin {
  username: string;
  remember: boolean;
}

export const readSavedLogin = (): SavedLogin | null => {
  try {
    const raw = localStorage.getItem(SAVED_LOGIN_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedLogin> & { password?: unknown };
    if (saved && typeof saved.username === 'string') {
      const cleaned: SavedLogin = {
        username: saved.username,
        remember: Boolean(saved.remember),
      };
      // 清理旧版本遗留在 localStorage 中的明文密码。
      if ('password' in saved) {
        localStorage.setItem(SAVED_LOGIN_KEY, JSON.stringify(cleaned));
      }
      return cleaned;
    }
  } catch {
    // localStorage 不可用（如隐私模式）时忽略，退回手动输入。
  }
  return null;
};

export const saveLogin = (saved: SavedLogin) => {
  try {
    localStorage.setItem(
      SAVED_LOGIN_KEY,
      JSON.stringify({ username: saved.username, remember: Boolean(saved.remember) }),
    );
  } catch {
    // 存不上就不保留，登录本身不受影响。
  }
};

export const clearSavedLogin = () => {
  try {
    localStorage.removeItem(SAVED_LOGIN_KEY);
  } catch {
    // 忽略。
  }
};

export const login = async (username: string, password: string, options?: { remember?: boolean }) => {
  try {
    const response = await api.post(
      '/auth/login',
      { username, password, remember: Boolean(options?.remember) },
      { withCredentials: true },
    );
    if (response.data.login) {
      return { success: true };
    } else {
      return { success: false, error: '登录失败' };
    }
  } catch (error) {
    console.error('登录错误:', error);
    return { success: false, error: getErrorMessage(error, '账号或密码不对。') };
  }
};

export const claimAccount = async (payload: { username: string; password: string; password_confirm: string }) => {
  try {
    const { data } = await api.post<SessionResponse>('/auth/claim', payload);
    if (data.authenticated && data.user) return { success: true as const, user: data.user };
    return { success: false as const, error: '账号设置失败，请重试。' };
  } catch (error) {
    return { success: false as const, error: getErrorMessage(error, '账号设置失败，请重试。') };
  }
};

export const startGuestSession = async () => {
  const response = await api.post<SessionResponse>('/auth/guest', {});
  return response.data;
};

export const logout = async () => {
  try {
    await api.post('/auth/logout', {}, { withCredentials: true });
    return { success: true };
  } catch (error) {
    console.error('登出错误:', error);
    return { success: false, error: '登出失败' };
  }
};

export const getUserInfo = (signal: AbortSignal) => {
  return api.get<IdentityUser>('/user/info', { signal });
};

export const updateUserInfo = (payload: ProfileFields) => {
  return api.put<ProfileFields>('/user/update', payload);
};

export default api;
