import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { lockScroll, unlockScroll } from '@/lib/scroll-lock';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  showClose?: boolean;
  label?: string;
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function Modal({ open, onClose, children, className, showClose = true, label = '对话框' }: ModalProps) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), 200);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !mounted) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockScroll();

    const timer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const first = panel.querySelector<HTMLElement>('[data-autofocus]')
        || panel.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled]), select:not([disabled])');
      (first || panel).focus({ preventScroll: true });
    }, 30);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('[role="listbox"][data-state="open"]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null || element === document.activeElement,
      );
      if (items.length === 0) {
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

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      unlockScroll();
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [open, mounted]);

  if (!mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-visible={visible}
      className={cn(
        'modal-backdrop fixed inset-0 z-50 overflow-y-auto bg-[#1c1a16]/32 p-3 sm:p-6 dark:bg-black/60',
        !visible && 'pointer-events-none',
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex min-h-full items-center justify-center py-4 sm:py-8">
        <div
          ref={panelRef}
          tabIndex={-1}
          data-visible={visible}
          className={cn(
            'modal-panel relative w-full max-w-3xl overflow-hidden rounded-xl border border-[color:var(--panel-line,#dbd4c9)] bg-[#FFFFFF] shadow-paper outline-none dark:border-[#322e28] dark:bg-[#1d1b17]',
            className,
          )}
        >
          {showClose && (
            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="absolute right-3 top-3 z-20 grid h-8 w-8 place-items-center rounded-lg border border-transparent text-[#8e836f] transition-colors duration-150 hover:border-[#d3cec4] hover:bg-[var(--panel-soft,#eeeae3)] hover:text-[#3b362e] dark:text-[#928775] dark:hover:border-[#39352d] dark:hover:bg-[#23201b] dark:hover:text-[#e9e5de]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
