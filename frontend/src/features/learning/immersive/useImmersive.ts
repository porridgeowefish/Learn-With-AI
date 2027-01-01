import { useCallback, useEffect, useMemo, useState } from 'react';
import { t } from '@/shared/lib/i18n';
import { buildGuide } from './guide';
import { finishedRound, readImmersive, rememberImmersiveTopic, roundExpired, writeImmersive, type ImmersiveRecord } from './storage';
import { drawRound, normalizeCipherInput, SECRET_LENGTH, validateSecret } from './strategy';

export const IMMERSIVE_MIN_MINUTES = 1;
export const IMMERSIVE_MAX_MINUTES = 600;

function load(slug: string) {
  return { slug, record: readImmersive(slug), timeUp: false };
}

function durationToMs(minutes: number) {
  return Number.isInteger(minutes) && minutes >= IMMERSIVE_MIN_MINUTES && minutes <= IMMERSIVE_MAX_MINUTES
    ? minutes * 60_000 : null;
}

const invalidDuration = () => t('请输入 {min}–{max} 之间的整数分钟。', {
  min: IMMERSIVE_MIN_MINUTES, max: IMMERSIVE_MAX_MINUTES,
});

export type ImmersiveController = ReturnType<typeof useImmersive>;

export function useImmersive(slug: string) {
  const [state, setState] = useState(() => load(slug));
  const current = state.slug === slug ? state : load(slug);
  if (current !== state) setState(current);
  const { record } = current;

  const commit = useCallback((next: ImmersiveRecord, timeUp = false) => {
    writeImmersive(slug, next);
    setState(previous => previous.slug === slug ? { slug, record: next, timeUp } : previous);
  }, [slug]);

  // Never request fullscreen for an expired round, even on the first render after a reload.
  const active = Boolean(record?.active && !roundExpired(record));
  useEffect(() => {
    if (!record?.active) return;
    const deadline = record.timerEndsAt;
    if (!roundExpired(record)) rememberImmersiveTopic(slug, true);
    if (deadline === null) return;

    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(check, Math.min(remaining, 2_000_000_000));
        return;
      }
      commit(finishedRound(record), true);
    };

    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
    };
  }, [commit, record, slug]);

  // A click can be delivered before a delayed timer callback after sleep.
  const finishIfDue = () => {
    if (!record || !roundExpired(record)) return false;
    commit(finishedRound(record), true);
    return true;
  };
  const dismissNotice = () => setState(previous => ({ ...previous, timeUp: false }));

  const timerEndsAt = active ? record?.timerEndsAt ?? null : null;
  const timerTotalMs = active ? record?.timerTotalMs ?? null : null;
  // Earlier records only have the duration and deadline.
  const startedAt = record?.startedAt ?? (timerEndsAt && timerTotalMs ? timerEndsAt - timerTotalMs : null);

  const enter = (minutes: number, original?: string): string | null => {
    if (active) return t('请先用密文解锁本轮学习。');
    const total = durationToMs(minutes);
    if (total === null) return invalidDuration();
    const checked = original === undefined ? undefined : validateSecret(original);
    if (checked && !checked.ok) return checked.error;
    const start = Date.now();
    commit({
      v: 1, ...drawRound(record, checked?.secret), active: true, startedAt: start,
      timerEndsAt: start + total, timerTotalMs: total,
    });
    return null;
  };

  const unlock = (value: string): string | null => {
    if (!record?.active || !record.scheme || !record.ciphertext) return t('当前不在沉浸学习中。');
    if (finishIfDue()) return null;
    const input = normalizeCipherInput(value);
    if (input.length !== SECRET_LENGTH || !/^[A-Z0-9]+$/.test(input)) return t('请填满 6 位密文。');
    if (input !== record.ciphertext) {
      return input === record.secret ? t('请输入密文。请按下方规则逐位计算。') : t('密文不正确，请对照规则逐位重算。');
    }
    commit(finishedRound(record));
    return null;
  };

  const setDuration = (minutes: number): string | null => {
    if (!record?.active) return t('当前不在沉浸学习中。');
    if (finishIfDue()) return null;
    const total = durationToMs(minutes);
    if (total === null) return invalidDuration();
    const now = Date.now();
    commit({ ...record, startedAt: startedAt ?? now, timerEndsAt: now + total, timerTotalMs: total });
    return null;
  };

  const dismissBreak = (breakAt: number) => {
    if (record?.active && !finishIfDue()) commit({ ...record, dismissedBreakAt: breakAt });
  };

  const guide = useMemo(() => (
    record?.active && record.scheme ? buildGuide(record.scheme, record.secret) : null
  ), [record?.active, record?.scheme, record?.secret]);

  return {
    record, active, guide, startedAt, timerEndsAt, timerTotalMs, enter, unlock, setDuration, dismissBreak,
    timeUp: current.timeUp, dismissNotice,
  };
}
