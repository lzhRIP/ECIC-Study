import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { BookMarked, CalendarDays, ListChecks, Sparkles, UserRound, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const TABS = [
  { path: '/vocab', label: '今日', icon: Sparkles, end: true },
  { path: '/vocab/books', label: '词书', icon: BookMarked, end: false },
  { path: '/vocab/calendar', label: '记录', icon: CalendarDays, end: false },
  { path: '/vocab/review', label: '错题', icon: ListChecks, end: false },
  { path: '/vocab/profile', label: '我的', icon: UserRound, end: false },
];

export function VocabNav() {
  return (
    <nav className="vocab-subnav" aria-label="词汇功能">
      <div className="vocab-subnav-inner">
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              className={({ isActive }) => cn('vocab-subnav-link', isActive && 'is-active')}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
              {item.label}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

export function PageHead({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="vocab-page-head">
      <div className="min-w-0">
        {eyebrow ? <p className="vocab-kicker">{eyebrow}</p> : null}
        <h1 className="vocab-title">{title}</h1>
        {description ? <p className="vocab-lede">{description}</p> : null}
      </div>
      {actions ? <div className="vocab-actions">{actions}</div> : null}
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('vocab-panel', className)}>{children}</section>;
}

export function Stat({
  value,
  label,
  hint,
}: {
  value: ReactNode;
  label: string;
  hint?: string;
}) {
  return (
    <div className="vocab-stat">
      <span className="vocab-stat-number">{value}</span>
      <span className="vocab-stat-label">{label}</span>
      {hint ? <span className="vocab-stat-hint">{hint}</span> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="vocab-empty">
      <div className="vocab-empty-mark" aria-hidden="true" />
      <p className="vocab-empty-title">{title}</p>
      {description ? <p className="vocab-empty-copy">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  wide,
}: {
  open: boolean;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const first = panel.querySelector<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
      (first || panel).focus({ preventScroll: true });
    }, 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (!items.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="vocab-overlay" role="presentation" onMouseDown={onClose}>
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn('vocab-modal', wide && 'vocab-modal-wide')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="vocab-modal-head">
          <div>
            <h2 className="vocab-modal-title">{title}</h2>
            {description ? <p className="vocab-modal-copy">{description}</p> : null}
          </div>
          <button type="button" className="vocab-icon-btn" onClick={onClose} aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="vocab-modal-body">{children}</div>
        {footer ? <div className="vocab-modal-actions">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cn('vocab-switch', checked && 'is-on')}
      onClick={() => onChange(!checked)}
    >
      <span className="vocab-switch-thumb" />
    </button>
  );
}

export function Spinner() {
  return <span className="vocab-spinner" aria-hidden="true" />;
}

export function InlineNote({ children }: { children: ReactNode }) {
  return <p className="vocab-inline-note">{children}</p>;
}
