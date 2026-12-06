import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="border-b border-[color:var(--panel-line,#e7e3db)] pb-5 dark:border-[#2d2a24]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[25px] font-semibold leading-tight tracking-[-0.022em] text-[color:var(--page-ink,#1d1b17)] sm:text-[29px] dark:text-[#f0ece6]">
            {title}
          </h1>
          {description ? (
            <p className="mt-2 max-w-[560px] text-[12.5px] leading-6 text-[color:var(--page-muted,#7b7160)] dark:text-[#ada28f]">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children ? <div className="mt-4">{children}</div> : null}
    </header>
  );
}