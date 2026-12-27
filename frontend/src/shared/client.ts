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
  [/^\u65e0\u6cd5\u8fde\u63a5 Gitee \u68c0\u67e5\u66f4\u65b0\uff1a(.*)$/, 'Cannot connect to Gitee to check for updates: $1'],
  [/^\u68c0\u67e5\u66f4\u65b0\u5931\u8d25\uff1aGitee \u8fd4\u56de (\d+)$/, 'Update check failed: Gitee returned $1'],
  [/^\u65e0\u6cd5\u8bfb\u53d6 Gitee \u53d1\u884c\u9644\u4ef6\uff1a(.*)$/, 'Cannot read the Gitee release attachment: $1'],
  [/^\u8bfb\u53d6 Gitee \u53d1\u884c\u9644\u4ef6\u5931\u8d25\uff1a(\d+)$/, 'Reading the Gitee release attachment failed: $1'],
  [/^\u65e0\u6cd5\u89e3\u6790 Gitee \u53d1\u884c\u9644\u4ef6\uff1a(.*)$/, 'Cannot parse the Gitee release attachment: $1'],
  [/^Gitee \u8fd4\u56de (\d+)$/, 'Gitee returned $1'],
  [/^\u5143\u5b9d\u641c\u7d22\u7ed3\u679c\u683c\u5f0f\u65e0\u6548: (.*)$/, 'The Yuanbao search result format is invalid: $1'],
  [/^\u65e0\u6cd5\u5728\u6b64\u4f4d\u7f6e\u6267\u884c\u7981\u6b62\u8986\u76d6\u7684\u91cd\u547d\u540d\u3002\u8bf7\u9009\u62e9\u652f\u6301\u6b64\u64cd\u4f5c\u7684\u672c\u5730\u6587\u4ef6\u7cfb\u7edf\uff1a(.*)$/, 'Non-overwriting rename is not possible here. Choose a local filesystem that supports it: $1'],
  [/^\u6a21\u578b\u8fd4\u56de\u7684\u5730\u56fe JSON \u683c\u5f0f\u6709\u8bef\uff08\u7b2c (\d+) \u884c\uff0c\u7b2c (\d+) \u5217\uff09\u3002$/, 'The map JSON returned by the model is malformed (line $1, column $2).'],
  [/^\u5f97\u5206 (\d+)\/(\d+)$/, 'Score $1/$2'],
  [/^\u4f60\u597d\uff0c\u6211\u662f\u300c(.*?)\u300d\u7684\u6559\u5e08\u3002\u4f60\u53ef\u4ee5\u76f4\u63a5\u544a\u8bc9\u6211\uff1a\u6700\u60f3\u5148\u5f04\u61c2\u4ec0\u4e48\u3001\u76ee\u524d\u5361\u5728\u54ea\u91cc\uff0c\u6216\u8005\u5e0c\u671b\u6211\u4ece\u54ea\u91cc\u5f00\u59cb\u5f15\u5bfc\uff1f$/, 'Hello - I am the teacher of "$1". Tell me directly: what do you want to understand first, where are you stuck, or where should I start guiding?'],
  [/^\u5148\u56de\u5fc6\u300c(.*?)\u300d\u7684\u5173\u952e\u5224\u65ad\uff0c\u518d\u7528\u4e00\u4e2a\u65b0\u573a\u666f\u89e3\u91ca\u5b83\u3002$/, 'First recall the key judgment of "$1", then explain it with a new scenario.'],
  [/^\u6559\u5b66\u53c2\u8003\u56fe\uff0c\u5916\u90e8\u5185\u5bb9\u4ec5\u4f5c\u89c2\u5bdf\u6750\u6599\u3002asset=(.*)$/, 'Teaching reference image; external content is observation material only. asset=$1'],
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
