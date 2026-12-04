import { useState } from 'react';
import type { ReactNode } from 'react';
import { MonitorCog, Palette, ShieldCheck } from 'lucide-react';

import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/ui/page-header';
import { applyReduceMotion, readReduceMotion, REDUCE_MOTION_KEY } from '@/lib/motion';
import { APP_VERSION } from '@/lib/version';

interface SettingsPageProps {
  darkMode: boolean;
  toggleDarkMode: () => void;
}

export function SettingsPage({ darkMode, toggleDarkMode }: SettingsPageProps) {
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
          <SettingRow
            icon={<Palette className="h-4 w-4" />}
            title="深色界面"
            description="使用深色背景。"
            control={<Switch checked={darkMode} onCheckedChange={toggleDarkMode} aria-label="切换深色界面" />}
          />
          <SettingRow
            icon={<MonitorCog className="h-4 w-4" />}
            title="减少动效"
            description="关闭页面过渡与大部分动画。跟随系统「减少动态效果」设置。"
            control={<Switch checked={reduceMotion} onCheckedChange={changeMotion} aria-label="减少动效" />}
          />
        </section>

        <section className="paper-card p-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#eeeae4] text-[#7c7362] dark:bg-[#25221d] dark:text-[#c6bfb2]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#2b2721] dark:text-[#e9e5de]">关于 ECIC 学习库</p>
              <p className="mt-1 text-[11.5px] leading-6 text-[#7c7362] dark:text-[#ada28f]">
                资料和讨论保存在服务器上，词汇学习数据只存在本机浏览器。
              </p>
              <p className="mt-3 text-[10.5px] tabular-nums text-[#a89d8a]">版本 {APP_VERSION}</p>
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
    <div className="flex items-center gap-4 border-b border-[#eeeae3] px-5 py-4 last:border-b-0 dark:border-[#2d2a24]">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#f2efea] text-[#7c7362] dark:bg-[#25221d] dark:text-[#c6bfb2]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-medium text-[#2b2721] dark:text-[#e9e5de]">{title}</p>
        <p className="mt-0.5 text-[11px] leading-5 text-[#8e836f] dark:text-[#a39782]">{description}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}
