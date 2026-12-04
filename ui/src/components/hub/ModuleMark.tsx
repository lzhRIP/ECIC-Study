import type { HubModuleConfig } from '@/lib/hubConfig';
import type { HubModule } from '@/services/hubApi';
import { HUB_MODULES } from '@/lib/hubConfig';
import { cn } from '@/lib/utils';

const INDEX = new Map<HubModule, string>(
  HUB_MODULES.map((item, index) => [item.module, String(index + 1).padStart(2, '0')]),
);

function Motif({ module }: { module: HubModule }) {
  if (module === 'course') {
    return (
      <svg viewBox="0 0 240 140" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
        <circle cx="186" cy="38" r="21" stroke="currentColor" strokeWidth="1" opacity="0.4" />
        <circle cx="186" cy="38" r="7" stroke="currentColor" strokeWidth="1" opacity="0.3" />
        {[0, 1, 2, 3].map((line) => (
          <line key={line} x1="20" y1={58 + line * 13} x2={156 - line * 17} y2={58 + line * 13} stroke="currentColor" strokeWidth="1" opacity="0.34" />
        ))}
        <line x1="20" y1="40" x2="102" y2="40" stroke="currentColor" strokeWidth="1" opacity="0.5" />
      </svg>
    );
  }

  if (module === 'competition') {
    return (
      <svg viewBox="0 0 240 140" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((line) => (
          <line key={line} x1={36 + line * 38} y1="132" x2={118 + line * 38} y2="-16" stroke="currentColor" strokeWidth="1" opacity="0.28" />
        ))}
        <path d="M170 22h42l-10 14 10 14h-42z" stroke="currentColor" strokeWidth="1" opacity="0.5" />
        <line x1="170" y1="22" x2="170" y2="82" stroke="currentColor" strokeWidth="1" opacity="0.4" />
      </svg>
    );
  }

  if (module === 'club') {
    return (
      <svg viewBox="0 0 240 140" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
        {[0, 1, 2].map((row) =>
          [0, 1, 2, 3, 4, 5].map((col) => (
            <circle key={`${row}-${col}`} cx={32 + col * 30} cy={42 + row * 28} r="2" fill="currentColor" opacity="0.3" />
          )),
        )}
        <circle cx="176" cy="72" r="34" stroke="currentColor" strokeWidth="1" opacity="0.4" />
        <circle cx="196" cy="58" r="12" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 240 140" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
      <rect x="46" y="38" width="110" height="72" stroke="currentColor" strokeWidth="1" opacity="0.38" />
      <path d="M46 38l55 38 55-38" stroke="currentColor" strokeWidth="1" opacity="0.38" />
      <rect x="166" y="28" width="28" height="34" stroke="currentColor" strokeWidth="1" opacity="0.42" />
      <path d="M166 28l28 34M194 28l-28 34" stroke="currentColor" strokeWidth="0.8" opacity="0.25" />
    </svg>
  );
}

export function ModuleMark({
  config,
  variant = 'strip',
  className,
}: {
  config: HubModuleConfig;
  variant?: 'strip' | 'panel' | 'thumb';
  className?: string;
}) {
  const index = INDEX.get(config.module) ?? '01';

  if (variant === 'thumb') {
    return (
      <div
        style={{ backgroundColor: config.accent }}
        className={cn('relative grid place-items-center overflow-hidden rounded-md text-[#f2f0ec]', className)}
      >
        <Motif module={config.module} />
        <span className="display-serif relative text-[15px] leading-none">{index}</span>
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: config.accent }}
      className={cn('relative overflow-hidden text-[#f2f0ec]', className)}
    >
      <Motif module={config.module} />
      <span
        className={cn(
          'display-serif absolute right-3 leading-none text-[#f2f0ec]/20',
          variant === 'panel' ? 'right-4 top-1 text-[104px]' : 'top-[-6px] text-[58px]',
        )}
      >
        {index}
      </span>
      <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-3">
        <span className={cn('font-medium tracking-[0.06em] text-[#f2f0ec]/90', variant === 'panel' ? 'text-[13px]' : 'text-[11px]')}>
          {config.shortTitle}
        </span>
        {variant === 'panel' && <span className="text-[10px] text-[#f2f0ec]/60">{config.eyebrow}</span>}
      </div>
    </div>
  );
}
