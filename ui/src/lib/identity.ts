export interface ProfileFields {
  nickname: string;
  description: string;
  grade: string;
  club_name: string;
}

export interface IdentityUser extends Partial<ProfileFields> {
  id: number;
  username: string;
  email: string;
  role: string;
  nickname: string;
  real_name?: string;
  avatar_url?: string;
  class_name?: string;
  uid?: string;
  /** 被警告次数（管理员/访客不返回） */
  warning_count?: number;
}

export interface SessionResponse {
  authenticated: boolean;
  user: IdentityUser | null;
}

export function getIdentityCapabilities(user: IdentityUser | null) {
  const isGuest = user?.role === 'guest';
  return {
    isGuest,
    canWrite: user !== null && !isGuest,
    isAdmin: user?.role === 'admin',
  };
}

export function syncSessionUser(current: IdentityUser | null, next: IdentityUser | null) {
  // 会话和认领响应只包含部分资料。同一账号保留已经加载的资料字段。
  return current && next && current.id === next.id ? { ...current, ...next } : next;
}

export function getProfileFields(user: Partial<ProfileFields>): ProfileFields {
  return {
    nickname: user.nickname ?? '',
    description: user.description ?? '',
    grade: user.grade ?? '',
    club_name: user.club_name ?? '',
  };
}

export function applyProfileUpdate(current: IdentityUser | null, userId: number, saved: ProfileFields) {
  return current?.id === userId ? { ...current, ...getProfileFields(saved) } : current;
}

export function isProfileDirty(saved: ProfileFields, form: ProfileFields) {
  return saved.nickname !== form.nickname ||
    saved.description !== form.description ||
    saved.grade !== form.grade ||
    saved.club_name !== form.club_name;
}
