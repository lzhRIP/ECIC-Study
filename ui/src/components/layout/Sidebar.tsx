import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookMarked,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Home,
  MessageSquare,
  Trophy,
  Users,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { UserDropdown } from './UserDropdown';
import { cn } from '@/lib/utils';

interface SidebarProps {
  currentPage: string;
  isMobile: boolean;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

const PRIMARY_ITEMS = [
  { page: 'home', path: '/', label: '主页', icon: Home },
  { page: 'library', path: '/library', label: '课内资料', icon: BookOpen },
  { page: 'competitions', path: '/competitions', label: '竞赛资料', icon: Trophy },
  { page: 'clubs', path: '/clubs', label: '社团档案', icon: Users },
  { page: 'legacy', path: '/legacy', label: '经验分享', icon: BookMarked },
  { page: 'forum', path: '/forum', label: '自由论坛', icon: MessageSquare },
] as const;

export function Sidebar({
  currentPage,
  isMobile,
  mobileMenuOpen,
  setMobileMenuOpen,
  sidebarCollapsed,
  toggleSidebar,
}: SidebarProps) {
  const [showText, setShowText] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    if (!sidebarCollapsed || isMobile) {
      const timer = setTimeout(() => setShowText(true), 120);
      return () => clearTimeout(timer);
    }
    setShowText(false);
  }, [sidebarCollapsed, isMobile]);

  const changePage = (path: string) => {
    navigate(path);
    if (isMobile) setMobileMenuOpen(false);
  };

  const collapsed = sidebarCollapsed && !isMobile;

  return (
    <aside
      className={cn(
        'relative z-40 flex h-full shrink-0 flex-col border-r border-[color:var(--panel-line,#e5e0d8)] bg-[var(--panel-soft,#f7f6f4)] text-[#1a1814] transition-[width,transform] duration-500 ease-silk dark:border-[#2a2721] dark:bg-[#1a1815] dark:text-[#e9e5de]',
        isMobile ? 'fixed inset-y-0 left-0 z-50 w-[268px]' : collapsed ? 'w-[64px]' : 'w-[240px]',
        isMobile && (mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'),
      )}
    >
      <div className={cn('flex h-[72px] shrink-0 items-center border-b border-[color:var(--panel-line,#e1dbd1)] dark:border-[#2a2721]', collapsed ? 'justify-center px-3' : 'justify-between px-5')}>
        {collapsed ? (
          <button
            type="button"
            onClick={() => changePage('/')}
            className="display-serif grid h-9 w-9 place-items-center border border-[#cfc9bf] text-[19px] leading-none text-[#3e3931] transition-colors duration-300 hover:border-[#8e836f] dark:border-[#39352d] dark:text-[#dfdad0] dark:hover:border-[#6e6657]"
            aria-label="返回主页"
          >
            E
          </button>
        ) : (
          <>
            <button type="button" onClick={() => changePage('/')} className="flex min-w-0 items-center gap-3 text-left">
              <span className="display-serif grid h-9 w-9 shrink-0 place-items-center border border-[#cfc9bf] text-[19px] leading-none text-[#3e3931] dark:border-[#39352d] dark:text-[#dfdad0]">
                E
              </span>
              <span className={cn('min-w-0 transition-opacity duration-300', showText ? 'opacity-100' : 'opacity-0')}>
                <span className="block text-[14px] font-medium tracking-tight">ECIC 学习库</span>
              </span>
            </button>
            {!isMobile && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 rounded-md text-[#8e836f] hover:bg-[var(--panel-soft,#ede8e0)] hover:text-[#3e3931] dark:text-[#928775] dark:hover:bg-[#25221d] dark:hover:text-[#e9e5de]"
                onClick={toggleSidebar}
                aria-label="收起侧栏"
              >
                <ChevronLeft size={15} />
              </Button>
            )}
          </>
        )}
      </div>

      <nav className="hub-scrollbar flex-1 overflow-y-auto px-2.5 py-5">
        {!collapsed && (
          <p className={cn('px-3 pb-2 text-[10.5px] font-medium tracking-[0.06em] text-[#a39783] transition-opacity duration-300', showText ? 'opacity-100' : 'opacity-0')}>
            资料
          </p>
        )}
        <div className="space-y-0.5">
          {PRIMARY_ITEMS.map((item) => (
            <SidebarItem
              key={item.page}
              icon={item.icon}
              text={item.label}
              collapsed={collapsed}
              showText={showText}
              onClick={() => changePage(item.path)}
              active={currentPage === item.page}
            />
          ))}
        </div>

      </nav>

      {collapsed && (
        <Button
          variant="ghost"
          size="icon"
          className="mx-auto mb-4 h-8 w-8 rounded-md text-[#8e836f] hover:bg-[var(--panel-soft,#ede8e0)] hover:text-[#3e3931] dark:text-[#928775] dark:hover:bg-[#25221d] dark:hover:text-[#e9e5de]"
          onClick={toggleSidebar}
          aria-label="展开侧栏"
        >
          <ChevronRight size={15} />
        </Button>
      )}

      <div className="border-t border-[color:var(--panel-line,#e1dbd1)] dark:border-[#2a2721]">
        <UserDropdown collapsed={collapsed} showText={showText} changePage={changePage} />
      </div>
    </aside>
  );
}

interface SidebarItemProps {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  text: string;
  collapsed: boolean;
  showText: boolean;
  onClick: () => void;
  active: boolean;
}

function SidebarItem({ icon: Icon, text, collapsed, showText, onClick, active }: SidebarItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group relative flex w-full items-center rounded-md py-2.5 text-left transition-colors duration-300 ease-silk',
        collapsed ? 'justify-center px-0' : 'px-3',
        active
          ? 'bg-[var(--panel-soft,#eae6e0)] text-[#2b2822] dark:bg-[#26231e] dark:text-[#edebe6]'
          : 'text-[#6f6657] hover:bg-[var(--panel-soft,#eeeae3)] hover:text-[#2b2822] dark:text-[#aea391] dark:hover:bg-[#23201b] dark:hover:text-[#e9e5de]',
      )}
      title={collapsed ? text : undefined}
      aria-current={active ? 'page' : undefined}
    >
      <span
        className={cn(
          'absolute left-0 top-1/2 h-3.5 w-px -translate-y-1/2 bg-[#5a5346] transition-all duration-300 ease-silk dark:bg-[#cac3b7]',
          active ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0',
        )}
      />
      <Icon
        size={17}
        className={cn(
          'shrink-0 transition-transform duration-300 ease-silk',
          active ? 'text-[#3e3931] dark:text-[#e9e5de]' : 'text-[#8a7f6c] group-hover:translate-x-[1px] dark:text-[#988d7b]',
        )}
      />
      {(!collapsed || showText) && (
        <span className={cn('ml-3 text-[13.5px] tracking-[0.005em] transition-opacity duration-300', showText ? 'opacity-100' : 'opacity-0')}>
          {text}
        </span>
      )}
    </button>
  );
}
