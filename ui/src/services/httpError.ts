export type HttpErrorKind =
  | 'guest_write'
  | 'banned'
  | 'forbidden'
  | 'unauthorized'
  | 'validation'
  | 'not_found'
  | 'network'
  | 'unknown';

export interface HttpError {
  kind: HttpErrorKind;
  status?: number;
  message?: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function readMessage(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

export function normalizeHttpError(error: unknown): HttpError {
  const failure = asRecord(error);
  const response = asRecord(failure?.response);
  const data = asRecord(response?.data);
  const status = typeof response?.status === 'number' ? response.status : undefined;
  const message = readMessage(data?.msg) ?? readMessage(data?.error);

  switch (status) {
    case 400:
    case 422:
      return { kind: 'validation', status, message };
    case 401:
      return { kind: 'unauthorized', status, message };
    case 403:
      if (data?.code === 'guest_write') return { kind: 'guest_write', status, message };
      // write_guard 的封禁响应只有 msg，用固定前缀识别，保留完整的解封时间。
      if (message?.startsWith('账号处于封禁状态，解除时间 ')) {
        return { kind: 'banned', status, message };
      }
      return { kind: 'forbidden', status, message };
    case 404:
      return { kind: 'not_found', status, message };
  }

  const code = failure?.code;
  if (!response && (code === 'ERR_NETWORK' || code === 'ECONNABORTED' || code === 'ETIMEDOUT')) {
    return { kind: 'network' };
  }
  return { kind: 'unknown', status, message };
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return normalizeHttpError(error).message ?? fallback;
}

export function isForbiddenError(error: unknown): boolean {
  return normalizeHttpError(error).status === 403;
}
