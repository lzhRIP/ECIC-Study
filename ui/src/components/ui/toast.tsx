import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

import { cn } from '@/lib/utils';
import { ToastContext, type ToastInput, type ToastVariant } from './toast-context';

interface ToastItem extends ToastInput {
  id: string;
}

const variantStyles: Record<ToastVariant, { bar: string; icon: string }> = {
  success: { bar: 'bg-[#736a5a]', icon: 'text-[#736a5a] dark:text-[#c6beb1]' },
  error: { bar: 'bg-[#98402F]', icon: 'text-[#98402F] dark:text-[#D99A87]' },
  info: { bar: 'bg-[color:var(--page-faint,#8e836f)]', icon: 'text-[color:var(--page-faint,#8e836f)] dark:text-[#b8af9f]' },
};

const variantIcons = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((input: ToastInput) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((current) => [...current.slice(-2), { ...input, id }]);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[min(360px,calc(100vw-2rem))] flex-col-reverse gap-2 sm:bottom-6 sm:right-6"
        aria-live="polite"
        aria-atomic="false"
      >
        <AnimatePresence initial={false}>
          {toasts.map((item) => (
            <ToastRow key={item.id} item={item} onDismiss={() => remove(item.id)} />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

function ToastRow({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const variant = item.variant || 'info';
  const Icon = variantIcons[variant];
  const style = variantStyles[variant];
  const duration = item.duration ?? (variant === 'error' ? 5200 : 3800);
  const dismissRef = useRef(onDismiss);
  const remainingRef = useRef(duration);
  const startedAtRef = useRef(0);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (paused) {
      if (startedAtRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = 0;
      }
      return;
    }
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => dismissRef.current(), remainingRef.current);
    return () => window.clearTimeout(timer);
  }, [paused, duration]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.99, transition: { duration: 0.14 } }}
      transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.7 }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      role={variant === 'error' ? 'alert' : 'status'}
      className="pointer-events-auto relative overflow-hidden rounded-lg border border-[color:var(--panel-line-strong,#dbd4c9)] bg-[#fcfcfc] shadow-[0_10px_36px_-18px_rgba(32,26,18,0.35)] dark:border-[#322e28] dark:bg-[#1d1b17]"
    >
      <span className={cn('absolute inset-y-0 left-0 w-[2px]', style.bar)} aria-hidden="true" />
      <div className="flex items-start gap-3 py-3 pl-4 pr-2.5">
        <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', style.icon)} />
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-[color:var(--page-ink,#2b2721)] dark:text-[#e9e5de]">{item.title}</p>
          {item.description && <p className="mt-0.5 text-[11.5px] leading-5 text-[color:var(--page-muted,#7c7362)] dark:text-[#ada28f]">{item.description}</p>}
          {item.action && (
            <button
              type="button"
              onClick={() => { item.action?.onClick(); onDismiss(); }}
              className="mt-2 text-[11.5px] font-medium text-[color:var(--page-muted,#6a6254)] underline decoration-[color:var(--panel-line-strong,#cac3b7)] underline-offset-4 hover:text-[color:var(--page-ink-secondary,#554e43)] dark:text-[#E08A6F]"
            >
              {item.action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="关闭提示"
          onClick={onDismiss}
          className="rounded-md p-1.5 text-[color:var(--page-faint,#a39783)] transition-colors duration-150 hover:bg-[color:var(--panel-selected,#ede8e0)] hover:text-[color:var(--page-ink-secondary,#3b362e)] dark:hover:bg-[#292620] dark:hover:text-[#e9e5de]"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      <span
        className={cn('absolute bottom-0 left-0 h-[1.5px] origin-left opacity-45', style.bar)}
        style={{
          width: '100%',
          animation: `toast-progress ${duration}ms linear forwards`,
          animationPlayState: paused ? 'paused' : 'running',
        }}
        aria-hidden="true"
      />
    </motion.div>
  );
}
