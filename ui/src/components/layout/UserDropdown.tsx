import { LogIn, LogOut, Settings, ShieldCheck, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';

interface UserDropdownProps {
  collapsed: boolean;
  showText: boolean;
  changePage: (page: string) => void;
}

export function UserDropdown({ collapsed, showText, changePage }: UserDropdownProps) {
  const navigate = useNavigate();
  const { user, isAdmin, isGuest, signOut } = useAuth();
  const nickname = user?.nickname || user?.real_name || user?.username || '';
  const displayName = nickname || (isAdmin ? '管理员' : isGuest ? '访客' : '已登录');
  const isLoading = !user;

  const handleLogout = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="flex items-center gap-2 pl-0.5">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="h-9 w-9 rounded-full border border-[#d3cec4] bg-[#FFFFFF] p-0 text-[12px] font-semibold text-[#3b362e] transition-colors duration-300 hover:border-[#867c6a] hover:bg-[#F4E9E1] hover:text-[#867c6a] dark:border-[#39352d] dark:bg-[#1d1b17] dark:text-[#dfdad0] dark:hover:border-[#E08A6F] dark:hover:bg-[#292620]"
          >
            {isLoading ? <User size={14} /> : (displayName?.[0] || <User size={14} />)}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52 rounded-xl border-[color:var(--panel-line,#dbd4c9)] bg-[#FFFFFF] text-[#3b362e] shadow-float dark:border-[#322e28] dark:bg-[#1d1b17] dark:text-[#dfdad0]" align="end" side="bottom" sideOffset={10}>
          <DropdownMenuLabel className="text-[11px] text-[#9e917b]">
            {isAdmin ? '管理员账户' : isGuest ? '访客身份' : '已登录账号'}
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="bg-[var(--panel-line,#e1dbd1)] dark:bg-[#2c2923]" />
          <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={() => changePage('/profile')}>
            <User className="mr-2 h-3.5 w-3.5" />
            <span>个人资料</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={() => changePage('/settings')}>
            <Settings className="mr-2 h-3.5 w-3.5" />
            <span>设置</span>
          </DropdownMenuItem>
          {isAdmin ? (
            <>
              <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={() => { window.open('/admin-console', '_blank', 'noopener,noreferrer'); }}>
                <ShieldCheck className="mr-2 h-3.5 w-3.5" />
                <span>管理后台（新标签页）</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={handleLogout}>
                <LogOut className="mr-2 h-3.5 w-3.5" />
                <span>退出管理员</span>
              </DropdownMenuItem>
            </>
          ) : isGuest ? (
            <>
              <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={() => changePage('/profile#account')}>
                <LogIn className="mr-2 h-3.5 w-3.5" />
                <span>设置我的 ID</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={() => changePage('/login')}>
                <LogIn className="mr-2 h-3.5 w-3.5" />
                <span>登录已有账号</span>
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem className="rounded-lg py-2 text-[13px] focus:bg-[var(--panel-soft,#ede8e0)] dark:focus:bg-[#292620]" onClick={handleLogout}>
              <LogOut className="mr-2 h-3.5 w-3.5" />
              <span>退出登录</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {(!collapsed || showText) && (
        <div className={`hidden min-w-0 text-[12px] text-[#6f6657] transition-opacity duration-300 sm:block dark:text-[#aea391] ${showText ? 'opacity-100' : 'opacity-0'}`}>
          {isLoading ? (
            <Skeleton className="h-3 w-16" />
          ) : (
            <span className="truncate">{displayName}</span>
          )}
        </div>
      )}
    </div>
  );
}
