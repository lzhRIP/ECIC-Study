import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Drawer } from 'vaul';
import {
  BookMarked,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Home,
  Inbox,
  LogIn,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  SpellCheck2,
  MessageSquare,
  Trophy,
  UserRound,
  Users,
  X,
} from 'lucide-react';

import { BrandMark } from '@/components/layout/BrandMark';
import { UserDropdown } from '@/components/layout/UserDropdown';
import { HUB_MODULES } from '@/lib/hubConfig';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountGate } from '@/components/layout/AccountGate';
import { cn } from '@/lib/utils';

interface SiteHeaderProps {
  currentPage: string;
  onOpenSearch: () => void;
}

const SIMPLE_ITEMS = [
  { page: 'home', path: '/', label: '主页', icon: Home },
  { page: 'vocab', path: '/vocab', label: '词汇', icon: SpellCheck2 },
  { page: 'forum', path: '/forum', label: '自由论坛', icon: MessageSquare },
  { page: 'feedback', path: '/feedback', label: '意见共享箱', icon: Inbox },
] as const;

const MOBILE_LIBRARY_ICONS = {
  course: BookOpen,
  competition: Trophy,
  club: Users,
  legacy: BookMarked,
};

const LIBRARY_PAGES = new Set(HUB_MODULES.map((module) => module.path.slice(1)));

export function SiteHeader({ currentPage, onOpenSearch }: SiteHeaderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { status, isAdmin, isGuest, signOut } = useAuth();
  const { openGate } = useAccountGate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  const go = (path: string) => {
    setMobileOpen(false);
    navigate(path);
  };

  const handleSignOut = async () => {
    setMobileOpen(false);
    await signOut();
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[color:var(--panel-line,#E8E3DA)] bg-[#FAF9F6]/90 [.theme-light_&]:bg-[color-mix(in_srgb,var(--canvas)_90%,transparent)] backdrop-blur-xl dark:border-[#2C2A25] dark:bg-[#141310]/90">
      <div className="mx-auto flex h-[60px] max-w-[1240px] items-center gap-3 px-4 sm:px-6">
        <button type="button" onClick={() => go('/')} className="group flex shrink-0 items-center gap-2.5 text-left">
          <BrandMark className="h-8 w-8 transition-transform duration-200 ease-silk group-hover:scale-[1.03]" />
          <span className="text-[13.5px] font-medium tracking-tight text-[#1C1B18] dark:text-[#F3EDE3]">ECIC 学习库</span>
        </button>

        <nav className="ml-3 hidden items-center gap-0.5 md:flex" aria-label="主导航">
          <NavButton active={currentPage === 'home'} onClick={() => go('/')}>主页</NavButton>

          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className={cn(
                  'group relative inline-flex items-center gap-1 rounded-md px-3 py-2 text-[13px] outline-none transition-colors duration-150',
                  LIBRARY_PAGES.has(currentPage)
                    ? 'text-[#1C1B18] dark:text-[#F3EDE3]'
                    : 'text-[#6E675B] hover:text-[#1C1B18] dark:text-[#A9A193] dark:hover:text-[#F3EDE3]',
                )}
              >
                资料库
                <ChevronDown className="h-3 w-3 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                <span
                  className={cn(
                    'absolute inset-x-3 -bottom-[1px] h-[1.5px] origin-left rounded-full bg-[#B4552D] transition-transform duration-200',
                    LIBRARY_PAGES.has(currentPage) ? 'scale-x-100' : 'scale-x-0',
                  )}
                />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={10}
                className="z-50 w-[190px] rounded-xl border border-[color:var(--panel-line,#E4DED4)] bg-white p-1.5 shadow-[0_18px_50px_-28px_rgba(32,26,18,0.35)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-top-1 data-[state=open]:duration-200 dark:border-[#332F27] dark:bg-[#1B1915]"
              >
                {HUB_MODULES.map((module) => {
                  const Icon = module.icon;
                  return (
                    <DropdownMenu.Item key={module.module} asChild>
                      <button
                        type="button"
                        onClick={() => go(module.path)}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] outline-none transition-colors data-[highlighted]:bg-[var(--panel-soft,#F5F1EA)] dark:data-[highlighted]:bg-[#26231D]',
                          currentPage === module.path.slice(1)
                            ? 'text-[#1C1B18] dark:text-[#F3EDE3]'
                            : 'text-[#3B362E] dark:text-[#D8CFC0]',
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-[#8B8579] dark:text-[#9E9587]" />
                        {module.shortTitle}
                      </button>
                    </DropdownMenu.Item>
                  );
                })}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          {SIMPLE_ITEMS.slice(1).map((item) => (
            <NavButton key={item.page} active={currentPage === item.page} onClick={() => go(item.path)}>
              {item.label}
            </NavButton>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => go('/timeline')}
            className={cn(
              'mr-1 hidden h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] transition-colors duration-150 lg:inline-flex',
              currentPage === 'timeline'
                ? 'border-[#CFC7BA] bg-[var(--panel-soft,#F1EDE5)] text-[#2A2722] dark:border-[#4A443A] dark:bg-[#26231D] dark:text-[#EDE6DA]'
                : 'border-[color:var(--panel-line,#E4DED4)] bg-white/60 text-[#6E675B] hover:border-[#CFC7BA] hover:text-[#2A2722] dark:border-[#332F27] dark:bg-transparent dark:text-[#A9A193] dark:hover:text-[#EDE6DA]',
            )}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            ECIC 时间规划图
          </button>
          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden h-8 items-center gap-2 rounded-full border border-[color:var(--panel-line,#E4DED4)] bg-white/60 px-3 text-[11.5px] text-[#8B8579] transition-colors duration-150 hover:border-[#CFC7BA] hover:text-[#3B362E] sm:flex dark:border-[#332F27] dark:bg-transparent dark:text-[#A9A193] dark:hover:text-[#EDE6DA]"
          >
            <Search className="h-3.5 w-3.5" />
            搜索
            <kbd className="ml-1 rounded border border-[color:var(--panel-line,#E8E3DA)] px-1 py-0.5 text-[9.5px] text-[#A39C8F] dark:border-[#3A362E]">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
          <button
            type="button"
            onClick={onOpenSearch}
            className="grid h-8 w-8 place-items-center rounded-full text-[#6E675B] transition-colors hover:bg-[var(--panel-soft,#F0ECE4)] sm:hidden dark:text-[#A9A193] dark:hover:bg-[#242119]"
            aria-label="搜索"
          >
            <Search className="h-4 w-4" />
          </button>

          {status === 'authenticated' ? (
            <UserDropdown collapsed={false} showText changePage={(path) => navigate(path)} />
          ) : (
            <>
              <Link
                to="/settings"
                aria-label="设置"
                aria-current={currentPage === 'settings' ? 'page' : undefined}
                className={cn(
                  'hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] transition-colors duration-150 ease-silk focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] md:inline-flex',
                  currentPage === 'settings'
                    ? 'bg-[var(--panel-soft,#EFEAE1)] font-medium text-[color:var(--page-ink,#1C1B18)] dark:bg-[#26231D] dark:text-[#F3EDE3]'
                    : 'text-[color:var(--page-muted,#6E675B)] hover:bg-[var(--panel-soft,#F3EFE8)] dark:text-[#A9A193] dark:hover:bg-[#242119]',
                )}
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
                设置
              </Link>
              <Link
                to="/login"
                state={{ from: location }}
                className="ml-1 inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-[color:var(--panel-line-strong,#D9D1C4)] bg-white/70 px-4 text-[12px] font-medium text-[color:var(--page-ink-secondary,#4A443B)] transition-colors duration-150 ease-silk hover:border-[color:var(--panel-line-hover,#BEB3A2)] hover:bg-white dark:border-[#3A352C] dark:bg-transparent dark:text-[#D8CFC0] dark:hover:border-[#5C554A] dark:hover:bg-[#242119]"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                登录
              </Link>
            </>
          )}

          <Drawer.Root open={mobileOpen} onOpenChange={setMobileOpen} direction="left">
            <Drawer.Trigger asChild>
              <button
                type="button"
                className="grid h-8 w-8 place-items-center rounded-md text-[#4A453C] transition-colors hover:bg-[var(--panel-soft,#F0ECE4)] md:hidden dark:text-[#D4CBBB] dark:hover:bg-[#242119]"
                aria-label="打开导航"
              >
                <Menu className="h-[18px] w-[18px]" />
              </button>
            </Drawer.Trigger>
            <Drawer.Portal>
              <Drawer.Overlay className="fixed inset-0 z-[70] bg-[#171512]/25 backdrop-blur-[2px]" />
              <Drawer.Content className="fixed inset-y-0 left-0 z-[71] flex w-[86vw] max-w-[320px] flex-col bg-[var(--page-canvas,#FAF9F6)] outline-none dark:bg-[#141310]">
                <Drawer.Title className="sr-only">导航</Drawer.Title>
                <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-[color:var(--panel-line,#E8E3DA)] px-4 dark:border-[#2C2A25]">
                  <span className="flex items-center gap-2 text-[13.5px] font-medium text-[#1C1B18] dark:text-[#F3EDE3]">
                    <BrandMark className="h-6 w-6" /> ECIC 学习库
                  </span>
                  <Drawer.Close asChild>
                    <button type="button" className="grid h-8 w-8 place-items-center rounded-md text-[#6E675B] hover:bg-[var(--panel-soft,#F0ECE4)] dark:text-[#A9A193] dark:hover:bg-[#242119]" aria-label="关闭导航">
                      <X className="h-4 w-4" />
                    </button>
                  </Drawer.Close>
                </div>

                <div className="hub-scrollbar flex-1 overflow-y-auto px-3 py-4">
                  <MobileGroup title="页面">
                    {SIMPLE_ITEMS.filter((item) => item.page === 'home').map((item) => (
                      <MobileItem key={item.page} icon={item.icon} label={item.label} active={currentPage === item.page} onClick={() => go(item.path)} />
                    ))}
                  </MobileGroup>
                  <MobileGroup title="学习">
                    <MobileItem icon={SpellCheck2} label="词汇" active={currentPage.startsWith('vocab')} onClick={() => go('/vocab')} />
                    <MobileItem icon={MessageSquare} label="自由论坛" active={currentPage === 'forum'} onClick={() => go('/forum')} />
                    <MobileItem icon={CalendarDays} label="ECIC 时间规划图" active={currentPage === 'timeline'} onClick={() => go('/timeline')} />
                    <MobileItem icon={Inbox} label="意见共享箱" active={currentPage === 'feedback'} onClick={() => go('/feedback')} />
                  </MobileGroup>
                  <MobileGroup title="资料库">
                    {HUB_MODULES.map((module) => (
                      <MobileItem
                        key={module.module}
                        icon={MOBILE_LIBRARY_ICONS[module.module]}
                        label={module.shortTitle}
                        active={currentPage === module.path.slice(1)}
                        onClick={() => go(module.path)}
                      />
                    ))}
                  </MobileGroup>
                  <MobileGroup title="账户">
                    {status === 'authenticated' && (
                      <MobileItem icon={UserRound} label="个人资料" active={currentPage === 'profile'} onClick={() => go('/profile')} />
                    )}
                    <MobileItem icon={Settings} label="设置" active={currentPage === 'settings'} onClick={() => go('/settings')} />
                    {status === 'authenticated' ? (
                      <>
                        {isAdmin ? (
                          <>
                            <MobileItem
                              icon={ShieldCheck}
                              label="管理后台（新标签页）"
                              active={currentPage === 'admin'}
                              onClick={() => {
                                setMobileOpen(false);
                                window.open('/admin-console', '_blank', 'noopener,noreferrer');
                              }}
                            />
                            <MobileItem icon={LogOut} label="退出管理员" active={false} onClick={() => { void handleSignOut(); }} />
                          </>
                        ) : isGuest ? (
                          <MobileItem
                            icon={UserRound}
                            label="设置我的 ID"
                            active={false}
                            onClick={() => { setMobileOpen(false); openGate(); }}
                          />
                        ) : (
                          <MobileItem icon={LogOut} label="退出登录" active={false} onClick={() => { void handleSignOut(); }} />
                        )}
                      </>
                    ) : (
                      <MobileItem
                        icon={LogIn}
                        label="登录"
                        active={false}
                        onClick={() => { setMobileOpen(false); navigate('/login', { state: { from: location } }); }}
                      />
                    )}
                  </MobileGroup>
                </div>

                <div className="shrink-0 border-t border-[color:var(--panel-line,#E8E3DA)] p-3 dark:border-[#2C2A25]">
                  <button
                    type="button"
                    onClick={() => { setMobileOpen(false); onOpenSearch(); }}
                    className="flex w-full items-center gap-2 rounded-lg border border-[color:var(--panel-line,#E4DED4)] px-3 py-2 text-[12px] text-[#6E675B] dark:border-[#332F27] dark:text-[#A9A193]"
                  >
                    <Search className="h-3.5 w-3.5" /> 搜索页面与资料
                  </button>
                </div>
              </Drawer.Content>
            </Drawer.Portal>
          </Drawer.Root>
        </div>
      </div>
    </header>
  );
}

function NavButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative rounded-md px-3 py-2 text-[13px] transition-colors duration-150',
        active ? 'text-[#1C1B18] dark:text-[#F3EDE3]' : 'text-[#6E675B] hover:text-[#1C1B18] dark:text-[#A9A193] dark:hover:text-[#F3EDE3]',
      )}
    >
      {children}
      <span
        className={cn(
          'absolute inset-x-3 -bottom-[1px] h-[1.5px] origin-left rounded-full bg-[#B4552D] transition-transform duration-200',
          active ? 'scale-x-100' : 'scale-x-0',
        )}
      />
    </button>
  );
}

function MobileGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <p className="mb-1.5 px-2 text-[10.5px] font-medium text-[color:var(--page-faint,#9A9386)]">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function MobileItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
        active
          ? 'bg-[var(--panel-soft,#EFEAE1)] font-medium text-[color:var(--page-ink,#1C1B18)] dark:bg-[#26231D] dark:text-[#F3EDE3]'
          : 'text-[color:var(--page-muted,#6E675B)] hover:bg-[var(--panel-soft,#F3EFE8)] dark:text-[#A9A193] dark:hover:bg-[#242119]',
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
      {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#B4552D]" />}
    </button>
  );
}
