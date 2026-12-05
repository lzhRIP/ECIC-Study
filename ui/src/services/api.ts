import axios from 'axios';

const API_BASE_URL = '/api'; // 本地运行：由 Vite 代理转发到本机后端

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // 添加这一行
});

// 访客尝试发布时，后端返回 code=guest_write；交给全局的身份提示弹窗处理，
// 页面本身不用各自实现一套「先去设置 ID」的跳转。
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const code = error?.response?.data?.code;
    if (status === 403 && code === 'guest_write') {
      window.dispatchEvent(new Event('ecic:open-account-gate'));
    }
    return Promise.reject(error);
  },
);

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  role: string;
  nickname: string;
  real_name?: string;
  avatar_url?: string;
  class_name?: string;
  grade?: string;
  club_name?: string;
  /** 被警告次数（管理员/访客不返回） */
  warning_count?: number;
}

export interface SessionResponse {
  authenticated: boolean;
  user: SessionUser | null;
}

export interface GuestSessionResponse extends SessionResponse {
  created?: boolean;
}

export interface EmailCodeResponse {
  msg: string;
  sent: boolean;
  email: string;
  expires_in: number;
  resend_after: number;
  dev_code?: string;
}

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
    const message = axios.isAxiosError(error) ? error.response?.data?.msg : '';
    return { success: false, error: message || '账号或密码不对。' };
  }
};

export const claimAccount = async (payload: { username: string; password: string; password_confirm: string }) => {
  try {
    const response = await api.post('/auth/claim', payload, { withCredentials: true });
    return { success: true, user: response.data.user as SessionUser };
  } catch (error) {
    const message = axios.isAxiosError(error) ? error.response?.data?.msg : '';
    return { success: false, error: message || '账号设置失败，请重试。' };
  }
};

export const register = async (payload: { email: string; password: string; nickname?: string }) => {
  try {
    await api.post('/auth/register', payload);
    return { success: true };
  } catch (error) {
    console.error('注册错误:', error);
    const message = axios.isAxiosError(error) ? error.response?.data?.msg : '';
    return { success: false, error: message || '注册失败，请重试。' };
  }
};

export const requestEmailCode = async (email: string) => {
  try {
    const response = await api.post<EmailCodeResponse>('/auth/email/request-code', { email });
    return { success: true, data: response.data };
  } catch (error) {
    const message = axios.isAxiosError(error) ? error.response?.data?.msg : '';
    return { success: false, data: null, error: message || '验证码发送失败，请重试。' };
  }
};

export const verifyEmailCode = async (email: string, code: string) => {
  try {
    const response = await api.post('/auth/email/verify-code', { email, code });
    return { success: true, data: response.data };
  } catch (error) {
    const message = axios.isAxiosError(error) ? error.response?.data?.msg : '';
    return { success: false, data: null, error: message || '验证码不正确，请重试。' };
  }
};

export const getSession = async (): Promise<SessionResponse> => {
  const response = await api.get<SessionResponse>('/auth/session');
  return response.data;
};

export const startGuestSession = async (): Promise<GuestSessionResponse> => {
  const response = await api.post<GuestSessionResponse>('/auth/guest', {});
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

export const getUserInfo = () => {
  return api.get('/user/info');
};

export const updateUserInfo = (payload: {
  nickname?: string;
  description?: string;
  grade?: string;
  club_name?: string;
}) => {
  return api.put('/user/update', payload);
};

// 添加 checkTokenValidity 功能
export const checkTokenValidity = async () => {
  try {
    await api.get('/user/info', { withCredentials: true });
    return true;
  } catch (_error) {
    return false;
  }
};

export const isAuthenticated = async () => {
  try {
    await api.get('/user/info', { withCredentials: true });
    return true;
  } catch (error) {
    return false;
  }
};

export default api;
