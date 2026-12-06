import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, MonitorCog, Palette, ShieldCheck } from 'lucide-react';

import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/ui/page-header';
import { applyReduceMotion, readReduceMotion, REDUCE_MOTION_KEY } from '@/lib/motion';
import { THEMES, type ThemeId } from '@/lib/theme';
import { APP_VERSION } from '@/lib/version';

interface SettingsPageProps {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
}

export function SettingsPage({ theme, onThemeChange }: SettingsPageProps) {
  const [reduceMotion, setReduceMotion] = useState(readReduceMotion);

  const changeMotion = (value: boolean) => {
    setReduceMotion(value);
    applyReduceMotion(value);
    window.localStorage.setItem(REDUCE_MOTION_KEY, value ? '1' : '0');
  };

  return (
    <div className="mx-auto w-full max-w-[920px] pb-16">
      <PageHeader title="设置" description="界面、动效与版本信息。设置仅保存在当前设备的浏览器中。" />

      <div className="mt-6 max-w-[680px] space-y-4">
        <section className="paper-card overflow-hidden">
          <div className="border-b border-[color:var(--panel-line,#eeeae3)] px-5 py-4 dark:border-[#2d2a24]">
            <div className="flex items-center gap-4">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--panel-soft,#f2efea)] text-[var(--ink-3)] dark:bg-[#25221d] dark:text-[#c6bfb2]">
                <Palette className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 id="theme-label" className="text-[12.5px] font-medium text-[var(--ink)]">主题</h2>
                <p id="theme-description" className="mt-0.5 text-[11px] leading-5 text-[var(--ink-3)]">
                  选择界面配色，仅保存在当前浏览器。
                </p>
              </div>
            </div>
            <div role="radiogroup" aria-labelledby="theme-label" aria-describedby="theme-description" className="mt-3 grid grid-cols-3 gap-2">
              {Object.values(THEMES).map(({ id, name, description, preview }) => (
                <label key={id} className="relative min-w-0 cursor-pointer">
                  <input
                    className="peer sr-only"
                    type="radio"
                    role="radio"
                    name="theme"
                    value={id}
                    checked={theme === id}
                    aria-checked={theme === id}
                    aria-describedby={`theme-${id}-description`}
                    onChange={() => onThemeChange(id)}
                  />
                  <span className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[color:var(--line-strong)] bg-[var(--surface)] px-1 text-[12.5px] font-medium text-[var(--ink)] transition-colors duration-200 ease-silk hover:bg-[var(--surface-2)] peer-checked:border-ring peer-checked:bg-[var(--surface-2)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring sm:gap-2">
                    <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rounded-sm border border-[color:var(--page-faint,#94918a)]" style={{ backgroundColor: preview }} />
                    <span>{name}</span>
                    {theme === id && <Check className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--ring))]" aria-hidden="true" />}
                  </span>
                  <span id={`theme-${id}-description`} hidden>{description}</span>
                </label>
              ))}
            </div>
          </div>
          <SettingRow
            icon={<MonitorCog className="h-4 w-4" />}
            title="减少动效"
            description="关闭页面过渡与大部分动画。跟随系统「减少动态效果」设置。"
            control={<Switch checked={reduceMotion} onCheckedChange={changeMotion} aria-label="减少动效" />}
          />
        </section>

        <section className="paper-card p-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--panel-soft,#eeeae4)] text-[color:var(--page-muted,#7c7362)] dark:bg-[#25221d] dark:text-[#c6bfb2]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[color:var(--page-ink,#2b2721)] dark:text-[#e9e5de]">关于 ECIC 学习库</p>
              <p className="mt-1 text-[11.5px] leading-6 text-[color:var(--page-muted,#7c7362)] dark:text-[#ada28f]">
                资料和讨论保存在服务器上，词汇学习数据只存在本机浏览器。
              </p>
              <p className="mt-3 text-[10.5px] tabular-nums text-[color:var(--page-faint,#a89d8a)]">版本 {APP_VERSION}</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function SettingRow({
  icon,
  title,
  description,
  control,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  control: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 border-b border-[color:var(--panel-line,#eeeae3)] px-5 py-4 last:border-b-0 dark:border-[#2d2a24]">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--panel-soft,#f2efea)] text-[color:var(--page-muted,#7c7362)] dark:bg-[#25221d] dark:text-[#c6bfb2]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-medium text-[color:var(--page-ink,#2b2721)] dark:text-[#e9e5de]">{title}</p>
        <p className="mt-0.5 text-[11px] leading-5 text-[color:var(--page-faint,#8e836f)] dark:text-[#a39782]">{description}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}
