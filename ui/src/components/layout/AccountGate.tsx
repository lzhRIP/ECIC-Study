import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, UserRound } from 'lucide-react';

import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/contexts/AuthContext';
import { onGuestWriteRequired } from '@/services/api';

const DISMISS_KEY = 'ecic-account-gate-dismissed';
const GUEST_INTRO_EXCLUDED_PATHS = new Set(['/login', '/settings']);

function canShowGuestIntro() {
  const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  return !GUEST_INTRO_EXCLUDED_PATHS.has(pathname);
}

interface AccountGateValue {
  /** 访客会先弹设置提示并返回 false；已设置 ID 的用户直接返回 true。 */
  ensureAccount: () => boolean;
  openGate: () => void;
}

const AccountGateContext = createContext<AccountGateValue | null>(null);

export function useAccountGate(): AccountGateValue {
  const value = useContext(AccountGateContext);
  return value || { ensureAccount: () => true, openGate: () => {} };
}

export function AccountGateProvider({ children }: { children: React.ReactNode }) {
  const { isGuest, canWrite } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const autoTried = useRef(false);

  // 第一次进站、身份还是访客时，主动说明一次。关掉后不再打扰。
  useEffect(() => {
    if (autoTried.current) return;
    if (!isGuest) return;
    autoTried.current = true;
    if (!canShowGuestIntro()) return;
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      dismissed = false;
    }
    if (dismissed) return;
    const timer = window.setTimeout(() => {
      if (canShowGuestIntro()) setOpen(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isGuest]);

  useEffect(() => onGuestWriteRequired(() => setOpen(true)), []);

  const close = useCallback(() => {
    setOpen(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // 隐私模式下 localStorage 不可用，忽略即可
    }
  }, []);

  const openGate = useCallback(() => setOpen(true), []);

  const ensureAccount = useCallback(() => {
    // 已设置 ID 的正式账号直接放行；访客或会话没建起来的一律先提示
    if (canWrite) return true;
    setOpen(true);
    return false;
  }, [canWrite]);

  const goProfile = () => {
    close();
    navigate('/profile#account');
  };

  return (
    <AccountGateContext.Provider value={{ ensureAccount, openGate }}>
      {children}
      <Modal open={open} onClose={close} className="max-w-[430px]" label="访客说明">
        <div className="p-6 sm:p-7">
          <span className="inline-flex items-center gap-1.5 text-[10.5px] tracking-[0.08em] text-[#918673] dark:text-[#a99e8b]">
            <UserRound className="h-3.5 w-3.5" />
            访客模式
          </span>
          <h2 className="display-serif mt-3 text-[24px] leading-[1.3] text-[#1d1b17] dark:text-[#f0ece6]">
            你现在的身份是访客
          </h2>
          <p className="mt-3 text-[12.5px] leading-6 text-[#7a7164] dark:text-[#ada28f]">
            浏览、搜索、看资料都不用账号。想发帖、评论或上传资料时，设置一个自己的 ID 就行，立刻生效，不需要审核。
          </p>
          <p className="mt-2 text-[11.5px] leading-5 text-[#98907f] dark:text-[#948b7c]">
            ID 一个人一个，不能重复；换手机或电脑也能用它登录。
          </p>

          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={goProfile}
              className="group inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#1d1b17] text-[12.5px] font-medium text-white transition-colors hover:bg-[#35312a] dark:bg-[#f0ece6] dark:text-[#1d1b17] dark:hover:bg-[#ded8cb]"
            >
              设置我的 ID
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
            <button
              type="button"
              onClick={close}
              className="inline-flex h-10 w-full items-center justify-center rounded-md text-[12px] text-[#7a7164] transition-colors hover:bg-[#f2eee8] dark:text-[#ada28f] dark:hover:bg-[#26231d]"
            >
              先随便看看
            </button>
          </div>

          <p className="mt-4 text-center text-[11px] text-[#a39783]">
            已经设置过 ID？
            <button
              type="button"
              onClick={() => {
                close();
                navigate('/login');
              }}
              className="ml-1 underline underline-offset-2 hover:text-[#6f6657] dark:hover:text-[#d6cfc2]"
            >
              去登录
            </button>
          </p>
        </div>
      </Modal>
    </AccountGateContext.Provider>
  );
}
