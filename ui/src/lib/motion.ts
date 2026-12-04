export const REDUCE_MOTION_KEY = 'ecic_reduce_motion';
export const REDUCE_MOTION_EVENT = 'ecic-reduce-motion-change';

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function readReduceMotion(): boolean {
  if (typeof window === 'undefined') return false;
  const stored = window.localStorage.getItem(REDUCE_MOTION_KEY);
  if (stored === '1') return true;
  if (stored === '0') return false;
  return prefersReducedMotion();
}

export function applyReduceMotion(value: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('reduce-motion', value);
  window.dispatchEvent(new CustomEvent<boolean>(REDUCE_MOTION_EVENT, { detail: value }));
}
