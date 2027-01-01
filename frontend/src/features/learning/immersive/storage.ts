// 沉浸式学习记录的本地存储：按学习专题（slug）隔离。

import { isScheme, SECRET_LENGTH, type ImmersiveScheme } from './strategy';

export const IMMERSIVE_STORAGE_VERSION = 1;

export interface ImmersiveRecord {
  v: 1;
  secret: string;
  scheme: ImmersiveScheme | null;
  ciphertext: string | null;
  active: boolean;
  timerEndsAt: number | null;
  timerTotalMs: number | null;
  startedAt?: number;
  dismissedBreakAt?: number;
}

export const immersiveStorageKey = (slug: string) => `lll.immersive.${slug}`;
const activeTabKey = 'lll.immersiveTab';

// A browser can restore an earlier document through Back, bypassing the SPA
// router. Only remember the topic here. The saved round is authoritative.
export function rememberImmersiveTopic(slug: string, active: boolean) {
  try {
    if (active) window.sessionStorage.setItem(activeTabKey, slug);
    else if (window.sessionStorage.getItem(activeTabKey) === slug) window.sessionStorage.removeItem(activeTabKey);
  } catch {
    // Session storage can be unavailable in private browsing.
  }
}

export function roundExpired(record: ImmersiveRecord, now = Date.now()) {
  return record.active && record.timerEndsAt !== null && now >= record.timerEndsAt;
}

export function finishedRound({ v, secret, scheme, ciphertext }: ImmersiveRecord): ImmersiveRecord {
  return { v, secret, scheme, ciphertext, active: false, timerEndsAt: null, timerTotalMs: null };
}

export function immersiveResumePath(): string | null {
  try {
    const slug = window.sessionStorage.getItem(activeTabKey);
    if (!slug) return null;
    const record = readImmersive(slug);
    if (record?.active && !roundExpired(record)) return `/project/${encodeURIComponent(slug)}/teacher`;
    if (record?.active) writeImmersive(slug, finishedRound(record));
    else rememberImmersiveTopic(slug, false);
  } catch {
    // Navigation inside the running app is still guarded.
  }
  return null;
}

const secretPattern = new RegExp(`^[A-Z0-9]{${SECRET_LENGTH}}$`);

function isTimerValue(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0);
}

function isCipherValue(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && secretPattern.test(value));
}

function isRecord(value: unknown): value is ImmersiveRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (record.v !== IMMERSIVE_STORAGE_VERSION) return false;
  if (typeof record.secret !== 'string' || !secretPattern.test(record.secret)) return false;
  if (typeof record.active !== 'boolean') return false;
  if (record.scheme !== null && !isScheme(record.scheme)) return false;
  if (!isCipherValue(record.ciphertext)) return false;
  if (!isTimerValue(record.timerEndsAt) || !isTimerValue(record.timerTotalMs)) return false;
  for (const timestamp of [record.startedAt, record.dismissedBreakAt]) {
    if (timestamp !== undefined && (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp < 0)) return false;
  }
  if (record.active && (!record.scheme || !record.ciphertext)) return false;
  return true;
}

export function readImmersive(slug: string): ImmersiveRecord | null {
  try {
    const raw = window.localStorage.getItem(immersiveStorageKey(slug));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeImmersive(slug: string, record: ImmersiveRecord): void {
  try {
    window.localStorage.setItem(immersiveStorageKey(slug), JSON.stringify(record));
    rememberImmersiveTopic(slug, record.active);
  } catch {
    // 本地存储不可用时仍可在当前页面内使用，不阻断界面。
  }
}

export function clearImmersive(slug: string): void {
  try {
    window.localStorage.removeItem(immersiveStorageKey(slug));
    rememberImmersiveTopic(slug, false);
  } catch {
    // 忽略本地存储不可用的情况。
  }
}
