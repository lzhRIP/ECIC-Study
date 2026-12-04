import { useEffect, useRef } from 'react';

const handlers = new Set<() => void>();

export function notifyPageShow() {
  handlers.forEach((handler) => handler());
  window.dispatchEvent(new CustomEvent('vocab:page-show'));
}

export function usePageShow(callback: () => void) {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    const run = () => callbackRef.current();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') run();
    };
    const onFocus = () => run();
    const onCustom = () => run();

    handlers.add(run);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('vocab:page-show', onCustom);
    run();

    return () => {
      handlers.delete(run);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('vocab:page-show', onCustom);
    };
  }, []);
}
