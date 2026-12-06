import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Inbox, MessageSquare, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { HubItem, HubStats } from '@/services/hubApi';
import { getHubStats } from '@/services/hubApi';
import { HUB_MODULES, getHubConfig } from '@/lib/hubConfig';
import { formatRelativeTime } from '@/lib/hubUtils';

export function HomePage() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<HubStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      setLoading(true);
      setFailed(false);

      // 首屏偶尔会赶上接口慢或被排队，失败就自己再试两次，
      // 不要把「没拿到」当成「没有内容」直接显示空态。
      for (let index = 0; index < 3; index += 1) {
        try {
          const data = await getHubStats();
          if (!mounted) return;
          setStats(data);
          setLoading(false);
          return;
        } catch {
          if (index === 2) {
            if (mounted) {
              setFailed(true);
              setLoading(false);
            }
            return;
          }
          await new Promise((resolve) => { window.setTimeout(resolve, 400 * (index + 1)); });
          if (!mounted) return;
        }
      }
    };

    void load();
    return () => { mounted = false; };
  }, [attempt]);

  const total = stats?.total ?? 0;

  return (
    <div className="pb-16">
      <section className="grid gap-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14">
        <div className="flex flex-col justify-center">
          <h1 className="text-[46px] font-semibold leading-[1.02] tracking-[-0.04em] text-[color:var(--page-ink,#1C1B18)] sm:text-[72px] dark:text-[#F3EDE3]">
            ECIC <span className="text-[#B4552D] dark:text-[#E08A6F]">Space</span>
          </h1>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button onClick={() => navigate('/library')} className="group h-9 gap-2 px-5">
              浏览资料
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </Button>
            <Button variant="outline" onClick={() => navigate('/library?create=1')} className="h-9 gap-1.5 px-4">
              <Plus className="h-3.5 w-3.5" />
              上传资料
            </Button>
          </div>

          <p className="mt-7 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[color:var(--page-faint,#8B8579)] dark:text-[#9A9386]">
            {loading ? (
              <span className="text-[color:var(--page-faint,#B5AEA1)]">正在读取</span>
            ) : failed ? (
              <span className="text-[color:var(--page-faint,#B5AEA1)]">统计读取失败</span>
            ) : (
              <>
                <span className="font-medium tabular-nums text-[color:var(--page-ink-secondary,#4A4439)] dark:text-[#CFC6B6]">{total} 条内容</span>
                <Dot />
                <span className="tabular-nums">{stats?.likes ?? 0} 次点赞</span>
                <Dot />
                <span className="tabular-nums">{stats?.comments ?? 0} 条讨论</span>
                <Dot />
                <span className="tabular-nums">{stats?.favorites ?? 0} 次收藏</span>
              </>
            )}
          </p>
        </div>

        <div className="paper-card flex flex-col p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3 border-b border-[color:var(--panel-line,#EFEAE2)] pb-3 dark:border-[#2C2A25]">
            <div>
              <h2 className="text-[13px] font-medium text-[color:var(--page-ink,#1C1B18)] dark:text-[#F3EDE3]">最近更新</h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/library')}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[color:var(--page-faint,#8B8579)] transition-colors duration-150 hover:bg-[color:var(--panel-soft,#F4F0E8)] hover:text-[#B4552D] dark:hover:bg-[#242119] dark:hover:text-[#E08A6F]"
            >
              全部资料
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>

          {loading ? (
            <div className="mt-1 space-y-0">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="border-b border-[color:var(--panel-line,#F1EDE6)] py-3 last:border-0 dark:border-[#2A2823]">
                  <div className="shimmer h-3 w-4/5 rounded" />
                  <div className="shimmer mt-2 h-2.5 w-1/2 rounded" />
                </div>
              ))}
            </div>
          ) : failed ? (
            <div className="flex flex-1 flex-col items-start justify-center py-10">
              <p className="text-[12.5px] text-[color:var(--page-faint,#8B8579)]">最近更新读取失败。</p>
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="mt-2 text-[12px] font-medium text-[#9A4524] underline decoration-[#d9b7a8] underline-offset-4 dark:text-[#E08A6F]"
              >
                重新加载
              </button>
            </div>
          ) : stats?.recent.length ? (
            <div className="mt-1">
              {stats.recent.slice(0, 6).map((item) => (
                <RecentRow
                  key={item.id}
                  item={item}
                  onClick={() => navigate(`${getHubConfig(item.module).path}?item=${item.id}`)}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-start justify-center py-10">
              <p className="text-[12.5px] text-[color:var(--page-faint,#8B8579)]">暂无内容。</p>
              <button
                type="button"
                onClick={() => navigate('/library?create=1')}
                className="mt-2 text-[12px] font-medium text-[#9A4524] underline decoration-[#d9b7a8] underline-offset-4 dark:text-[#E08A6F]"
              >
                上传第一份资料
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="mt-12">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[color:var(--page-ink,#1C1B18)] dark:text-[#F3EDE3]">资料库</h2>
          </div>
          <span className="pb-0.5 text-[11px] tabular-nums text-[color:var(--page-faint,#9A9386)]">{loading ? '—' : `${total} 条`}</span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HUB_MODULES.map((module) => {
            const Icon = module.icon;
            return (
              <button
                key={module.module}
                type="button"
                onClick={() => navigate(module.path)}
                className="module-tile group"
                style={
                  {
                    '--tile-accent': module.accent,
                    '--tile-accent-dark': module.accentDark,
                  } as CSSProperties
                }
              >
                <span aria-hidden="true" className="module-tile__rule" />
                <Icon className="module-tile__icon h-[17px] w-[17px] shrink-0" strokeWidth={1.7} />
                <span className="module-tile__title truncate">{module.shortTitle}</span>
                <span className="module-tile__meta">
                  <span className="module-tile__count">
                    {loading ? '—' : `${stats?.by_module[module.module] ?? 0} ${module.unit}`}
                  </span>
                  <ArrowUpRight className="module-tile__arrow h-3.5 w-3.5 shrink-0" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="mt-3">
        <div className="flex flex-col gap-4 rounded-lg border border-[color:var(--panel-line,#E5DFD5)] bg-[var(--panel-soft,#FBF8F2)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-[#2C2A25] dark:bg-[#1F1C16]">
          <div className="flex items-center gap-3">
            <MessageSquare className="h-[17px] w-[17px] shrink-0 text-[color:var(--page-muted,#6F6859)] dark:text-[#B0A794]" strokeWidth={1.7} />
            <p className="text-[14.5px] font-medium tracking-[-0.01em] text-[color:var(--page-ink,#1F1D19)] dark:text-[#F0E9DD]">自由论坛</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1.5 px-3" onClick={() => navigate('/feedback')}>
              <Inbox className="h-3.5 w-3.5" />
              意见共享箱
            </Button>
            <Button variant="outline" size="sm" className="group shrink-0 gap-1.5 px-3.5" onClick={() => navigate('/forum')}>
              进入论坛
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Button>
          </div>
        </div>
      </section>

    </div>
  );
}

function Dot() {
  return <span aria-hidden="true" className="h-1 w-1 rounded-full bg-[color:var(--panel-line-strong,#C9C1B2)] dark:bg-[#4A443A]" />;
}

function RecentRow({ item, onClick }: { item: HubItem; onClick: () => void }) {
  const config = getHubConfig(item.module);
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-start gap-3 border-b border-[color:var(--panel-line,#F1EDE6)] px-1 py-3 text-left transition-colors duration-150 last:border-0 hover:bg-[color:var(--panel-soft,#FAF7F1)] dark:border-[#2A2823] dark:hover:bg-[#211E19]"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-medium text-[color:var(--page-ink,#2A2722)] transition-colors group-hover:text-[#B4552D] dark:text-[#EDE6DA] dark:group-hover:text-[#E08A6F]">
          {item.title}
        </span>
        <span className="mt-0.5 block truncate text-[10.5px] text-[color:var(--page-faint,#9A9386)]">
          {config.shortTitle} · {item.author.name} · {formatRelativeTime(item.updated_at)}
        </span>
      </span>
      <ArrowUpRight className="mt-1 h-3.5 w-3.5 shrink-0 text-[color:var(--page-faint,#C3BBAD)] opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
    </button>
  );
}
