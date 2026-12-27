// Fetch wrapper used by every API call. Centralizes error shape, base URL,
// and AbortController wiring.

import { API_BASE } from '@/shared/lib/constants';
import { currentLocale, t } from '@/shared/lib/i18n';

// Backend-origin messages: dictionary first, then en-only pattern matching for
// interpolated Go errors (fmt.Errorf with %s/%w), which no exact-key dictionary
// can match. Chinese mode stays identity.
const BACKEND_PATTERNS: [RegExp, string][] = [
  [/^\u6a21\u578b (\S+) \u4e0d\u652f\u6301\u601d\u8003\u5f3a\u5ea6 (\S+)\uff0c\u8bf7\u91cd\u65b0\u9009\u62e9$/, 'Model $1 does not support thinking intensity $2. Choose again'],
  [/^\u8bfe\u7a0b\u5173\u8054\u8fc1\u79fb\u5931\u8d25 \[(.*?)\]: (.*)$/, 'Course association migration failed [$1]: $2'],
  [/^\u5143\u5b9d\u641c\u7d22 (.*): (.*)$/, 'Yuanbao search $1: $2'],
  [/^\u667a\u8c31Plan\u521d\u59cb\u5316\u5931\u8d25: (.*)$/, 'Zhipu Plan initialization failed: $1'],
  [/^\u667a\u8c31Plan\u641c\u7d22: (.*)$/, 'Zhipu Plan search: $1'],
  [/^\u8d44\u6599 "([^"]*)" \u7684\u89e3\u6790\u7ed3\u679c\u4e0d\u53ef\u7528\uff0c\u8bf7\u91cd\u65b0\u4e0a\u4f20\u3002$/, 'Parse result for material "$1" is unavailable. Re-upload it.'],
  [/^\u5b89\u88c5\u5305\u8eab\u4efd\u6838\u9a8c\u5931\u8d25\uff1a(.*)$/, 'Installer identity verification failed: $1'],
];
function backendMessage(msg: string): string {
  const viaDict = t(msg);
  if (viaDict !== msg) return viaDict;
  if (currentLocale() !== 'en') return msg;
  for (const [re, en] of BACKEND_PATTERNS) {
    const m = msg.match(re);
    if (m) return en.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? '');
  }
  return msg;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  // Set to true for endpoints that return plain text instead of JSON.
  rawText?: boolean;
}

// request() dispatches a fetch, throws ApiError on non-2xx, and returns
// parsed JSON (or raw text when rawText:true).
export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {}, signal, rawText = false } = opts;

  const init: RequestInit = {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    signal,
  };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch (err) {
    // Network / CORS / aborted. Re-throw with a useful message; the caller
    // decides whether to surface a toast or just log it.
    throw new ApiError(0, `network: ${(err as Error).message}`, null);
  }

  const text = await res.text();
  if (!res.ok) {
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }
    const detail = parsed && typeof parsed === 'object' && 'error' in parsed ? (parsed as { error: unknown }).error : null;
    const message = typeof detail === 'string' ? detail : detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string' ? detail.message : res.statusText;
    const msg = message || `HTTP ${res.status}`;
    throw new ApiError(res.status, backendMessage(msg), parsed);
  }

  if (rawText) {
    return text as unknown as T;
  }

  if (!text) return null as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    // Server sent non-JSON in a 2xx — treat as raw text.
    return text as unknown as T;
  }
}

// Convenience verbs — keep call sites readable.
export const http = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>(path, { ...opts, method: 'GET' }),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>(path, { ...opts, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>(path, { ...opts, method: 'PUT', body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>(path, { ...opts, method: 'DELETE' }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>(path, { ...opts, method: 'PATCH', body }),
};
