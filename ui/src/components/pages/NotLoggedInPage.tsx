import { FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Settings, ShieldCheck } from 'lucide-react';

import { BrandMark } from '@/components/layout/BrandMark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { getIdentityCapabilities } from '@/lib/identity';
import { clearSavedLogin, login, readSavedLogin, saveLogin } from '@/services/api';

type LoginState = {
  from?: { pathname?: string; search?: string };
  adminRequired?: boolean;
};

function readDestination(state: LoginState | null) {
  const from = state?.from;
  return from?.pathname ? `${from.pathname}${from.search || ''}` : '/';
}

export function NotLoggedInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin, refresh } = useAuth();
  const state = (location.state || null) as LoginState | null;
  const destination = readDestination(state);
  const adminRequired = Boolean(state?.adminRequired);

  const [username, setUsername] = useState(() => readSavedLogin()?.username ?? '');
  const [password, setPassword] = useState('');
  const [keepUsername, setKeepUsername] = useState(() => Boolean(readSavedLogin()));
  const [remember, setRemember] = useState(() => readSavedLogin()?.remember ?? false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    const result = await login(username.trim(), password, { remember });
    if (!result.success) {
      setError(result.error || '账号或密码错误。');
      setSubmitting(false);
      return;
    }
    if (keepUsername) {
      saveLogin({ username: username.trim(), remember });
    } else {
      clearSavedLogin();
    }
    const nextIdentity = getIdentityCapabilities(await refresh(true));
    if (!nextIdentity.canWrite) {
      setError('登录未成功，请重试。');
      setSubmitting(false);
      return;
    }
    if (adminRequired && !nextIdentity.isAdmin) {
      setError('该页面仅限管理员访问。');
      setSubmitting(false);
      return;
    }
    const fallback = nextIdentity.isAdmin ? '/admin' : '/';
    navigate(destination === '/login' ? fallback : destination, { replace: true });
  };

  return (
    <div className="min-h-screen bg-[var(--page-canvas,#FCFAF5)] text-[color:var(--page-ink,#1a1814)] dark:bg-[#14120f] dark:text-[#eeeae4]">
      <div className="mx-auto grid min-h-screen w-full max-w-[1100px] md:grid-cols-[1.08fr_0.92fr]">
        <section className="flex flex-col justify-center px-6 py-10 sm:px-10 md:py-14 xl:px-14">
          <div className="max-w-lg">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link
                to="/"
                className="inline-flex items-center gap-2 text-[11.5px] text-[color:var(--page-faint,#8e836f)] transition-colors hover:text-[color:var(--page-ink-secondary,#3b362e)] dark:hover:text-[#dfdad0]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                返回学习库
              </Link>
              <Link
                to="/settings"
                className="inline-flex items-center gap-2 rounded-sm text-[11.5px] text-[color:var(--page-muted,#6f6657)] transition-colors duration-150 ease-silk hover:text-[color:var(--page-ink,#3b362e)] dark:text-[#aea391] dark:hover:text-[#dfdad0]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                外观设置
              </Link>
            </div>
            <div className="mt-10 flex items-center gap-2.5">
              <BrandMark className="h-9 w-9" />
              <span className="text-[14px] font-medium tracking-tight">ECIC 学习库</span>
            </div>
            <h1 className="display-serif mt-10 text-[34px] leading-[1.18] sm:text-[42px]">
              登录
            </h1>
            <p className="mt-5 max-w-md text-[13.5px] leading-8 text-[color:var(--page-muted,#6f6657)] dark:text-[#aea391]">
              访客可以直接浏览全部内容。设置过 ID 的用户在这里登录，换手机或电脑都能接着用同一个身份。
            </p>
            <div className="mt-8 border-l-2 border-[color:var(--panel-line-strong,#d1cbc0)] pl-4 text-[12px] leading-6 text-[color:var(--page-faint,#8e836f)] dark:border-[#39352d] dark:text-[#988e7c]">
              还没有 ID？打开「个人资料」填一个就行，立刻生效，不需要审核。ID 一个人一个，不能重复。
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center px-6 pb-12 pt-2 sm:px-10 md:py-14">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[380px] rounded-xl border border-[color:var(--panel-line,#e7e3db)] bg-white/75 p-6 shadow-[0_24px_70px_-52px_rgba(44,35,22,0.55)] sm:p-7 dark:border-[#2d2a24] dark:bg-[#1b1915]/80"
          >
            <div className="flex items-center gap-2 text-[10.5px] font-medium tracking-[0.08em] text-[color:var(--page-faint,#918673)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              账号登录
            </div>

            {isAdmin ? (
              <div className="mt-6">
                <h2 className="display-serif text-[28px] leading-tight">已登录</h2>
                <p className="mt-3 text-[12.5px] leading-6 text-[color:var(--page-muted,#7f7564)] dark:text-[#a99e8b]">
                  当前账号具备评论管理权限。
                </p>
                <Link
                  to="/admin"
                  className="mt-6 inline-flex h-10 w-full items-center justify-center rounded-md bg-[color:var(--page-ink,#1d1b17)] text-[12.5px] font-medium text-white transition-colors hover:bg-[color:var(--page-ink-secondary,#35312a)] dark:bg-[#f0ece6] dark:text-[#1d1b17]"
                >
                  打开管理后台
                </Link>
                <Link
                  to="/"
                  className="mt-3 inline-flex h-10 w-full items-center justify-center rounded-md border border-[color:var(--panel-line,#dfd9ce)] text-[12.5px] text-[color:var(--page-ink-secondary,#5d5649)] transition-colors hover:bg-[var(--panel-soft,#f2f0ec)] dark:border-[#39352d] dark:text-[#d6cfc2] dark:hover:bg-[#221f1b]"
                >
                  返回学习库
                </Link>
              </div>
            ) : (
              <>
                <h2 className="display-serif mt-5 text-[29px] leading-tight">登录账号</h2>
                <p className="mt-2.5 text-[12.5px] leading-6 text-[color:var(--page-faint,#8e836f)] dark:text-[#928775]">
                  {adminRequired ? '该页面仅限管理员访问。' : '管理员账号与已设置账号的用户可在此登录。'}
                </p>

                <form onSubmit={handleSubmit} className="mt-7 space-y-5">
                  <label className="block">
                    <span className="text-[10px] tracking-[0.08em] text-[color:var(--page-faint,#918673)]">ID</span>
                    <Input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      autoComplete="username"
                      className="mt-1 h-11 rounded-none border-x-0 border-t-0 border-b border-[color:var(--panel-line,#e7e3db)] bg-transparent px-0 text-[13px] focus-visible:ring-0 focus-visible:ring-offset-0 dark:border-[#39352d]"
                      placeholder="请输入 ID"
                      required
                      autoFocus
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] tracking-[0.08em] text-[color:var(--page-faint,#918673)]">密码</span>
                    <div className="relative">
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="current-password"
                        className="mt-1 h-11 rounded-none border-x-0 border-t-0 border-b border-[color:var(--panel-line,#e7e3db)] bg-transparent px-0 pr-10 text-[13px] focus-visible:ring-0 focus-visible:ring-offset-0 dark:border-[#39352d]"
                        placeholder="请输入密码"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((visible) => !visible)}
                        className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-[color:var(--page-faint,#918673)] transition-colors hover:text-[color:var(--page-ink-secondary,#4a453b)] dark:hover:text-[#dfdad0]"
                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </label>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#6f6657] transition-colors hover:text-[#3b362e] dark:text-[#aea391] dark:hover:text-[#dfdad0]">
                      <input
                        type="checkbox"
                        checked={keepUsername}
                        onChange={(event) => setKeepUsername(event.target.checked)}
                        className="h-3.5 w-3.5 accent-[#1d1b17] dark:accent-[#f0ece6]"
                      />
                      记住账号
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#6f6657] transition-colors hover:text-[#3b362e] dark:text-[#aea391] dark:hover:text-[#dfdad0]">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(event) => setRemember(event.target.checked)}
                        className="h-3.5 w-3.5 accent-[#1d1b17] dark:accent-[#f0ece6]"
                      />
                      30 天内自动登录
                    </label>
                  </div>
                  {(keepUsername || remember) && (
                    <p className="text-[11px] leading-5 text-[#918673] dark:text-[#988e7c]">
                      {keepUsername && remember
                        ? '本机仅记住账号，不保存明文密码；30 天内打开网站保持登录。'
                        : keepUsername
                          ? '本机仅记住账号，不保存明文密码；如需保存密码请使用浏览器自带密码管理。'
                          : '30 天内打开网站保持登录，本机不保存密码。'}
                    </p>
                  )}

                  {error && (
                    <div className="border-l-2 border-[#98402F] pl-3 text-[11px] leading-5 text-[#8B3A2B] dark:text-[#D99A87]">
                      {error}
                    </div>
                  )}

                  <Button type="submit" disabled={submitting} className="group h-11 w-full rounded-md">
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        正在登录
                      </>
                    ) : (
                      <>
                        登录
                        <ArrowRight className="ml-2 h-4 w-4 transition-transform duration-300 ease-silk group-hover:translate-x-1" />
                      </>
                    )}
                  </Button>
                </form>
              </>
            )}
          </motion.div>
        </section>
      </div>
    </div>
  );
}
