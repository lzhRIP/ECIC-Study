import { motion } from 'motion/react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export interface TabItem<K extends string = string> {
  key: K;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export function AnimatedTabs<K extends string>({
  items,
  value,
  onChange,
  layoutId,
  ariaLabel,
  className,
  itemClassName,
}: {
  items: TabItem<K>[];
  value: K;
  onChange: (value: K) => void;
  layoutId: string;
  ariaLabel: string;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn('tab-strip flex items-center gap-1 overflow-x-auto', className)}
    >
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={cn(
              'relative flex shrink-0 snap-start items-center gap-1.5 rounded-md px-2.5 py-2 text-[12px] transition-colors duration-150',
              active
                ? 'font-medium text-[color:var(--page-ink,#1d1b17)] dark:text-[#f0ece6]'
                : 'text-[color:var(--page-faint,#867b69)] hover:bg-[color:var(--panel-soft,#f2eee8)] hover:text-[color:var(--page-ink,#2b2721)] dark:text-[#ada28f] dark:hover:bg-[#221f1b] dark:hover:text-[#e9e5de]',
              itemClassName,
            )}
          >
            {item.icon}
            {item.label}
            {typeof item.count === 'number' && (
              <span className={cn('tabular-nums text-[10px]', active ? 'text-[color:var(--page-faint,#9e917b)]' : 'text-[color:var(--page-faint,#ada28f)]')}>
                {item.count}
              </span>
            )}
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-x-2 -bottom-[1px] h-[2px] rounded-full bg-[#B4552D] dark:bg-[#E08A6F]"
                transition={{ type: 'spring', stiffness: 360, damping: 34, mass: 0.8 }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
