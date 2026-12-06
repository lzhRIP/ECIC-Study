export interface SessionIdentity {
  id: number;
  role: string;
}

let identity: SessionIdentity | null = null;
const listeners = new Set<(identity: SessionIdentity | null) => void>();

export function publishSessionIdentity(next: SessionIdentity | null) {
  if (identity?.id === next?.id && identity?.role === next?.role) return;
  identity = next;
  listeners.forEach((listener) => listener(identity));
}

export function subscribeSessionIdentity(listener: (identity: SessionIdentity | null) => void) {
  listeners.add(listener);
  listener(identity);
  return () => { listeners.delete(listener); };
}
