import { useEffect, useRef } from 'react';
import { subscribeVocab } from './store';

export function usePageShow(callback: () => void, observeVocab = false) {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    const run = () => callbackRef.current();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') run();
    };
    const onFocus = () => run();
    const unsubscribe = observeVocab ? subscribeVocab(run) : undefined;
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    run();

    return () => {
      unsubscribe?.();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [observeVocab]);
}
