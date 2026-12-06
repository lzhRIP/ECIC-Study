import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-context';
import { useAuth } from '@/contexts/AuthContext';
import { getProfileFields, isProfileDirty, type IdentityUser, type ProfileFields } from '@/lib/identity';

const ROLE_LABELS: Record<string, string> = {
  guest: '访客',
  student: '学生',
  teacher: '教师',
  admin: '管理员',
};

const GRADE_OPTIONS = [
  { key: 'g10', label: '高一' },
  { key: 'g11', label: '高二' },
  { key: 'g12', label: '高三' },
];

const GRADE_LABELS: Record<string, string> = { g10: '高一', g11: '高二', g12: '高三' };

export function ProfilePage() {
  const { user, loadProfile } = useAuth();
  const userId = user?.id;
  const profileReady = Boolean(user?.uid);

  useEffect(() => {
    if (userId === undefined || profileReady) return;
    const controller = new AbortController();
    void loadProfile(userId, controller.signal).catch((error) => {
      if (!controller.signal.aborted) console.error('获取用户信息失败:', error);
    });
    return () => controller.abort();
  }, [loadProfile, profileReady, userId]);

  if (!user || !profileReady) {
    return (
      <div className="mx-auto w-full max-w-[1080px] space-y-6">
        <div className="shimmer h-8 w-40" />
        <div className="shimmer h-48 w-full" />
      </div>
    );
  }

  return <ProfileEditor key={user.id} userInfo={user} />;
}

function ProfileEditor({ userInfo }: { userInfo: IdentityUser }) {
  const { toast } = useToast();
  const { isGuest, saveProfile, claimIdentity } = useAuth();
  const [draft, setDraft] = useState<Partial<ProfileFields>>({});
  const [accountForm, setAccountForm] = useState({ username: '', password: '', passwordConfirm: '' });
  const [accountError, setAccountError] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveRef = useRef<() => void>(() => {});
  const location = useLocation();
  const gradeRef = useRef<HTMLDivElement | null>(null);
  const accountRef = useRef<HTMLElement | null>(null);
  const [gradeHighlight, setGradeHighlight] = useState(false);
  const [accountHighlight, setAccountHighlight] = useState(false);

  // 从时间规划图点「设置年级」进来时，直接定位到年级那一栏
  useEffect(() => {
    if (location.hash !== '#grade') return;
    const scrollTimer = window.setTimeout(() => {
      gradeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setGradeHighlight(true);
    }, 200);
    const fadeTimer = window.setTimeout(() => setGradeHighlight(false), 2400);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [location.hash]);

  // 从访客提示点「设置我的 ID」进来时，定位到账号卡片
  useEffect(() => {
    if (location.hash !== '#account' || !isGuest) return;
    const scrollTimer = window.setTimeout(() => {
      accountRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setAccountHighlight(true);
    }, 200);
    const fadeTimer = window.setTimeout(() => setAccountHighlight(false), 2400);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [location.hash, isGuest]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const savedSnapshot = getProfileFields(userInfo);
  const form = { ...savedSnapshot, ...draft };
  const dirty = isProfileDirty(savedSnapshot, form);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  const editField = (field: keyof ProfileFields, value: string) => {
    setDraft((current) => {
      const next = { ...current, [field]: value };
      if (!saving && value === savedSnapshot[field]) delete next[field];
      return next;
    });
  };

  const handleClaim = async () => {
    if (claiming || saving) return;
    setAccountError('');
    const username = accountForm.username.trim();
    if (!/^[A-Za-z0-9_\-\u4e00-\u9fff]{3,24}$/.test(username)) {
      setAccountError('ID 需要 3-24 个字符，只能用中英文、数字、下划线或短横线。');
      return;
    }
    if (accountForm.password.length < 6) {
      setAccountError('密码至少 6 位。');
      return;
    }
    if (accountForm.password !== accountForm.passwordConfirm) {
      setAccountError('两次输入的密码不一致。');
      return;
    }
    setClaiming(true);
    try {
      const result = await claimIdentity({
        username,
        password: accountForm.password,
        password_confirm: accountForm.passwordConfirm,
      });
      if (!result.success) {
        setAccountError(result.error || '账号设置失败，请重试。');
        return;
      }
      setAccountForm({ username: '', password: '', passwordConfirm: '' });
      toast({ title: 'ID 已设置', description: '换手机或平板也能用这个 ID 登录。' });
    } catch (error) {
      console.error('设置账号失败:', error);
      setAccountError('账号设置失败，请重试。');
    } finally {
      setClaiming(false);
    }
  };

  const handleSave = async () => {
    if (saving || claiming || !dirty) return;
    if (!form.nickname.trim()) {
      toast({ title: '昵称不能为空', variant: 'error' });
      return;
    }
    setSaving(true);
    try {
      await saveProfile(userInfo.id, {
        nickname: form.nickname.trim(),
        description: form.description.trim(),
        grade: form.grade,
        club_name: form.club_name.trim(),
      });
      setDraft((current) => {
        const next = { ...current };
        for (const field of Object.keys(draft) as (keyof ProfileFields)[]) {
          if (current[field] === draft[field]) delete next[field];
        }
        return next;
      });
      toast({ title: '已保存' });
    } catch (error) {
      console.error('保存资料失败:', error);
      toast({ title: '保存失败', description: '请稍后重试。', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };
  saveRef.current = handleSave;

  return (
    <div className="mx-auto w-full max-w-[1080px] pb-16">
      <PageHeader
        title="个人资料"
        actions={dirty ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--panel-line-strong,#dcd6cb)] bg-[color:var(--panel-soft,#f6f3ef)] px-2.5 py-1 text-[10.5px] text-[color:var(--page-muted,#665e50)] dark:border-[#2F4A3F] dark:bg-[#2C2119] dark:text-[#E08A6F]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B4552D]" />
            有未保存的修改
          </span>
        ) : undefined}
      />

      {isGuest && (
        <section
          ref={accountRef}
          id="account"
          className={`paper-card mt-6 scroll-mt-24 overflow-hidden transition-shadow duration-500 ${
            accountHighlight ? 'ring-2 ring-[color:var(--panel-line-hover,#C9B99F)] dark:ring-[#6B5C46]' : ''
          }`}
        >
          <div className="border-b border-[color:var(--panel-line-strong,#e1dbd1)] p-5 sm:p-6 dark:border-[#2d2a24]">
            <h2 className="text-[17px] font-medium text-[color:var(--page-ink,#1d1b17)] dark:text-[#f0ece6]">设置你的 ID</h2>
            <p className="mt-1.5 text-[12px] leading-6 text-[color:var(--page-muted,#7c7362)] dark:text-[#ada28f]">
              填完立刻生效，不需要审核。ID 一个人一个，不能重复；设置后换手机或电脑也能用它登录，已发布的内容和收藏都会保留。
            </p>
          </div>
          <form
            className="p-5 sm:p-6"
            onSubmit={(event) => {
              event.preventDefault();
              void handleClaim();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">ID</span>
                <Input
                  value={accountForm.username}
                  onChange={(event) => setAccountForm({ ...accountForm, username: event.target.value })}
                  maxLength={24}
                  autoComplete="username"
                  placeholder="3–24 个字符"
                  className="h-9"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">密码</span>
                <Input
                  type="password"
                  value={accountForm.password}
                  onChange={(event) => setAccountForm({ ...accountForm, password: event.target.value })}
                  maxLength={72}
                  autoComplete="new-password"
                  placeholder="不少于 6 位"
                  className="h-9"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">确认密码</span>
                <Input
                  type="password"
                  value={accountForm.passwordConfirm}
                  onChange={(event) => setAccountForm({ ...accountForm, passwordConfirm: event.target.value })}
                  maxLength={72}
                  autoComplete="new-password"
                  placeholder="请再次输入密码"
                  className="h-9"
                />
              </label>
            </div>
            {accountError && (
              <p className="mt-3 border-l-2 border-[#98402F] pl-3 text-[11.5px] leading-5 text-[#8B3A2B] dark:text-[#D99A87]">
                {accountError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[10.5px] text-[color:var(--page-faint,#a39783)]">设置后，这个 ID 会显示在右上角。</p>
              <Button type="submit" className="h-9 rounded-lg px-4" disabled={claiming || saving}>
                {claiming ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
                {claiming ? '保存中' : '保存 ID'}
              </Button>
            </div>
          </form>
        </section>
      )}

      <div className="mt-6 grid gap-7 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="space-y-6">
          <div className="paper-card overflow-hidden">
            <div className="relative flex flex-wrap items-center gap-5 border-b border-[color:var(--panel-line-strong,#e1dbd1)] p-6 dark:border-[#2d2a24] sm:p-8">
              <Avatar className="h-16 w-16 border-[3px] border-[color:var(--panel-line,#f2f0ec)] dark:border-[#1a1815]">
                <AvatarImage src={userInfo.avatar_url} alt={userInfo.nickname || userInfo.real_name} />
                <AvatarFallback className="bg-[color:var(--panel-selected,#eae6e0)] text-[18px] text-[color:var(--page-muted,#6f6657)] dark:bg-[#292620] dark:text-[#cbc4b9]">
                  {(userInfo.nickname || userInfo.real_name)?.[0] || 'E'}
                </AvatarFallback>
              </Avatar>
              <div className="relative min-w-0">
                <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--page-ink,#171512)] dark:text-[#edebe6]">{form.nickname || userInfo.real_name}</h2>
                <p className="mt-1 text-[11px] text-[color:var(--page-faint,#8e836f)] dark:text-[#928775]">
                  {GRADE_LABELS[form.grade] || userInfo.class_name || 'ECIC'} · {ROLE_LABELS[userInfo.role] || userInfo.role || '成员'}
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8">
              <label className="block">
                <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">昵称</span>
                <Input
                  value={form.nickname}
                  onChange={(event) => editField('nickname', event.target.value)}
                  maxLength={24}
                  className="h-9"
                />
              </label>

              <label className="mt-5 block">
                <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">个人简介</span>
                <Textarea
                  value={form.description}
                  onChange={(event) => editField('description', event.target.value)}
                  maxLength={200}
                  className="min-h-[88px] leading-6"
                  placeholder="一两句话介绍自己。"
                />
              </label>

              <div id="grade" ref={gradeRef} className="mt-5 scroll-mt-24">
                <div
                  className={
                    gradeHighlight
                      ? '-mx-3 -my-2 rounded-xl bg-[color:var(--panel-selected,#f6eee0)] px-3 py-2 transition-colors duration-500 dark:bg-[#2b2620]'
                      : '-mx-3 -my-2 rounded-xl bg-transparent px-3 py-2 transition-colors duration-500'
                  }
                >
                  <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">年级</span>
                  <div className="flex flex-wrap gap-1.5">
                    {GRADE_OPTIONS.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => editField('grade', form.grade === option.key ? '' : option.key)}
                        aria-pressed={form.grade === option.key}
                        className={
                          form.grade === option.key
                            ? 'rounded-full border border-[color:var(--panel-line-hover,#c9bba6)] bg-[color:var(--panel-selected,#f2ece1)] px-3 py-1 text-[11px] text-[color:var(--page-ink-secondary,#3b362e)] dark:border-[#4a4338] dark:bg-[#2a261f] dark:text-[#ede6da]'
                            : 'rounded-full border border-[color:var(--panel-line-strong,#ddd6ca)] px-3 py-1 text-[11px] text-[color:var(--page-faint,#857d6f)] transition-colors hover:border-[color:var(--panel-line-hover,#c4bbaa)] dark:border-[#39352d] dark:text-[#a9a193]'
                        }
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="mt-5 block">
                <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7c7362)]">社团</span>
                <Input
                  value={form.club_name}
                  onChange={(event) => editField('club_name', event.target.value)}
                  maxLength={64}
                  className="h-9"
                />
              </label>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--panel-line,#eeeae3)] pt-4 dark:border-[#2d2a24]">
                <div>
                  <p className="text-[10.5px] text-[color:var(--page-faint,#a39783)]">
                    {isGuest ? '登录 ID：还没有设置' : `登录 ID：${userInfo.username}`}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--page-faint,#a89d8a)]">Ctrl / ⌘ + S 保存</p>
                </div>
                <Button className="h-9 rounded-lg px-4" onClick={handleSave} disabled={saving || claiming || !dirty}>
                  {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
                  {saving ? '保存中' : dirty ? '保存修改' : '已保存'}
                </Button>
              </div>
            </div>
          </div>
        </section>

        <aside className="space-y-4">
          <div className="paper-card p-5">
            <Link to="/forum" className="inline-flex h-8 items-center rounded-md border border-[color:var(--panel-line-strong,#dcd5ca)] px-3 text-[11px] text-[color:var(--page-ink-secondary,#5d5649)] transition-colors hover:border-[color:var(--panel-line-hover,#bbb2a3)] hover:bg-[color:var(--panel-soft,#f2f0ec)] dark:border-[#39352d] dark:text-[#d6cfc2] dark:hover:bg-[#221f1b]">
              去自由论坛
            </Link>
            <dl className="mt-5 space-y-3">
              <div className="flex items-baseline justify-between gap-3 border-b border-[color:var(--panel-line,#eeeae3)] pb-3 dark:border-[#2d2a24]">
                <dt className="text-[11px] text-[color:var(--page-faint,#9e917b)]">角色</dt>
                <dd className="text-[12.5px] text-[color:var(--page-ink-secondary,#3b362e)] dark:text-[#dfdad0]">{ROLE_LABELS[userInfo.role] || userInfo.role || '学生'}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[color:var(--panel-line,#eeeae3)] pb-3 dark:border-[#2d2a24]">
                <dt className="text-[11px] text-[color:var(--page-faint,#9e917b)]">班级</dt>
                <dd className="text-[12.5px] text-[color:var(--page-ink-secondary,#3b362e)] dark:text-[#dfdad0]">{userInfo.class_name || '—'}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[color:var(--panel-line,#eeeae3)] pb-3 dark:border-[#2d2a24]">
                <dt className="text-[11px] text-[color:var(--page-faint,#9e917b)]">年级</dt>
                <dd className="text-[12.5px] text-[color:var(--page-ink-secondary,#3b362e)] dark:text-[#dfdad0]">{GRADE_LABELS[form.grade] || '—'}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[11px] text-[color:var(--page-faint,#9e917b)]">UID</dt>
                <dd className="text-[11px] tabular-nums text-[color:var(--page-ink-secondary,#3b362e)] dark:text-[#dfdad0]">{userInfo.uid}</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
