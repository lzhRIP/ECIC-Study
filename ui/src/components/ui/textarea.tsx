import * as React from 'react';

import { cn } from '@/lib/utils';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        'flex min-h-[92px] w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-[12.5px] leading-6 text-[var(--ink-2)] ring-offset-background transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-[var(--faint)] hover:border-[color:var(--panel-line-hover,#bdb5a6)] focus-visible:border-[#B4552D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#39352d] dark:bg-transparent dark:text-[#dfdad0] dark:placeholder:text-[#827867] dark:hover:border-[#4c463b]',
        className,
      )}
      ref={ref}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';

export { Textarea };
