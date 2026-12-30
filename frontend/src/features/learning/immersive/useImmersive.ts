import { t } from '@/shared/lib/i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { buildGuide, type Guide } from './guide';
import { clearImmersive, readImmersive, writeImmersive, type ImmersiveRecord } from './storage';
import {
  drawScheme,
  encryptSecret,
  normalizeCipherInput,
  normalizeSecret,
  validateSecret,
  type ImmersiveScheme,
} from './strategy';

export const IMMERSIVE_MIN_MINUTES = 1;
export const IMMERSIVE_MAX_MINUTES = 600;
export const AUTO_EXIT_NOTICE = '本次沉浸时间到，已自动退出。';

export interface ImmersiveController {
  slug: string;
  record: ImmersiveRecord | null;
  active: boolean;
  hasSecret: boolean;
  scheme: ImmersiveScheme | null;
  guide: Guide | null;
  timerEndsAt: number | null;
  timerTotalMs: number | null;
  notice: string | null;
  setup: (secret: string, confirmation: string) => string | null;
  enter: (minutes: number) => string | null;
  unlock: (value: string) => string | null;
  setDuration: (minutes: number) => string | null;
  dismissNotice: () => void;
}

interface LoadedState {
  slug: string;
  record: ImmersiveRecord | null;
  notice: string | null;
}

function load(slug: string): LoadedState {
  return { slug, record: readImmersive(slug), notice: null };
}

const inactiveRound: Pick<ImmersiveRecord, 'active' | 'timerEndsAt' | 'timerTotalMs'> = {
  active: false,
  timerEndsAt: null,
  timerTotalMs: null,
};

function durationToMs(minutes: number): number | null {
  if (!Number.isInteger(minutes) || minutes < IMMERSIVE_MIN_MINUTES || minutes > IMMERSIVE_MAX_MINUTES) return null;
  return minutes * 60_000;
}

export function useImmersive(slug: string): ImmersiveController {
  const [state, setState] = useState<LoadedState>(() => load(slug));
  if (state.slug !== slug) {
    setState(load(slug));
  }
  const current = state.slug === slug ? state : load(slug);
  const { record, notice } = current;

  const commit = useCallback((next: ImmersiveRecord | null, nextNotice: string | null) => {
    if (next) writeImmersive(slug, next);
    else clearImmersive(slug);
    setState((previous) => (previous.slug === slug ? { slug, record: next, notice: nextNotice } : previous));
  }, [slug]);

  const active = Boolean(record?.active);
  const endsAt = active ? record?.timerEndsAt ?? null : null;

  useEffect(() => {
    if (!endsAt) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const expire = () => {
      if (disposed) return;
      const latest = readImmersive(slug);
      if (!latest || !latest.active) return;
      const next: ImmersiveRecord = { ...latest, ...inactiveRound };
      writeImmersive(slug, next);
      setState((previous) => (previous.slug === slug ? { slug, record: next, notice: t(AUTO_EXIT_NOTICE) } : previous));
    };

    const check = () => {
      if (disposed || !endsAt) return;
      const remaining = endsAt - Date.now();
      if (remaining <= 0) {
        expire();
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(check, Math.min(remaining, 2_000_000_000));
    };

    check();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [slug, endsAt]);

  const setup = useCallback((secretInput: string, confirmation: string): string | null => {
    const check = validateSecret(secretInput);
    if (!check.ok) return check.error;
    if (normalizeSecret(confirmation).replace(/\s+/g, '') !== check.secret) {
      return t('两次输入的密码不一致。');
    }
    commit({
      v: 1,
      secret: check.secret,
      scheme: record?.scheme ?? null,
      ciphertext: record?.ciphertext ?? null,
      active: false,
      timerEndsAt: null,
      timerTotalMs: null,
    }, null);
    return null;
  }, [commit, record?.scheme, record?.ciphertext]);

  const enter = useCallback((minutes: number): string | null => {
    if (!record?.secret) return t('请先设置密码。');
    const total = durationToMs(minutes);
    if (total === null) return t('请输入 {min}–{max} 之间的整数分钟。', { min: IMMERSIVE_MIN_MINUTES, max: IMMERSIVE_MAX_MINUTES });
    const scheme = drawScheme(record.scheme);
    commit({
      v: 1,
      secret: record.secret,
      scheme,
      ciphertext: encryptSecret(record.secret, scheme),
      active: true,
      timerEndsAt: Date.now() + total,
      timerTotalMs: total,
    }, null);
    return null;
  }, [commit, record]);

  const unlock = useCallback((value: string): string | null => {
    if (!record?.active || !record.scheme || !record.ciphertext) return t('当前不在沉浸学习中。');
    const input = normalizeCipherInput(value);
    if (!new RegExp(`^[A-Z0-9]{6}$`).test(input)) return t('请填满 6 位密文。');
    if (input === record.secret) return t('这是原密码，不是密文。请按规则算出密文后再填写。');
    if (input !== record.ciphertext) return t('密文不正确，请对照规则逐位重算。');
    commit({ ...record, ...inactiveRound }, null);
    return null;
  }, [commit, record]);

  const setDuration = useCallback((minutes: number): string | null => {
    if (!record?.active) return t('当前不在沉浸学习中。');
    const total = durationToMs(minutes);
    if (total === null) return t('请输入 {min}–{max} 之间的整数分钟。', { min: IMMERSIVE_MIN_MINUTES, max: IMMERSIVE_MAX_MINUTES });
    commit({ ...record, timerEndsAt: Date.now() + total, timerTotalMs: total }, null);
    return null;
  }, [commit, record]);

  const dismissNotice = useCallback(() => {
    setState((previous) => (previous.slug === slug ? { ...previous, notice: null } : previous));
  }, [slug]);

  const guide = useMemo(() => (
    record?.active && record.scheme ? buildGuide(record.scheme, record.secret) : null
  ), [record?.active, record?.scheme, record?.secret]);

  return {
    slug,
    record,
    active,
    hasSecret: Boolean(record?.secret),
    scheme: record?.scheme ?? null,
    guide,
    timerEndsAt: endsAt,
    timerTotalMs: active ? record?.timerTotalMs ?? null : null,
    notice,
    setup,
    enter,
    unlock,
    setDuration,
    dismissNotice,
  };
}
