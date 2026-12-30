// 沉浸式学习的加密策略池：每种规则都保持「每位一步、可心算」。
// 加密、指南、密文校验共用这一份定义，避免规则文案与计算脱节。

export interface MulDigitRule {
  kind: 'mul';
  a: number;
  b: number;
}

export interface SquareDigitRule {
  kind: 'square';
  b: number;
}

export type DigitRule = MulDigitRule | SquareDigitRule;

export interface LetterRule {
  direction: 'right' | 'left';
  shift: number;
}

export interface ImmersiveScheme {
  digit: DigitRule;
  letter: LetterRule;
}

export const SECRET_LENGTH = 6;
export const MUL_FACTORS = [2, 3, 4] as const;
export const ADDENDS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export const LETTER_SHIFTS = [2, 3, 4, 5, 6, 7] as const;

export type SecretCheck =
  | { ok: true; secret: string }
  | { ok: false; error: string };

export function normalizeSecret(value: string): string {
  return value.trim().toUpperCase();
}

export function validateSecret(value: string): SecretCheck {
  const secret = value.replace(/\s+/g, '').toUpperCase();
  if (!new RegExp(`^[A-Z0-9]{${SECRET_LENGTH}}$`).test(secret)) {
    return { ok: false, error: `请输入 ${SECRET_LENGTH} 位字母或数字。` };
  }
  if (!/[A-Z]/.test(secret) || !/[0-9]/.test(secret)) {
    return { ok: false, error: '密码需同时包含字母和数字。' };
  }
  return { ok: true, secret };
}

export function normalizeCipherInput(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function cipherMatches(input: string, expected: string): boolean {
  return normalizeCipherInput(input) === normalizeCipherInput(expected);
}

export function encryptChar(ch: string, scheme: ImmersiveScheme): string {
  const code = ch.charCodeAt(0);
  if (code >= 48 && code <= 57) {
    const digit = code - 48;
    const rule = scheme.digit;
    const raw = rule.kind === 'mul' ? digit * rule.a + rule.b : digit * digit + rule.b;
    return String(raw % 10);
  }
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
    const index = (code >= 97 ? code - 97 : code - 65);
    const delta = scheme.letter.direction === 'right' ? scheme.letter.shift : -scheme.letter.shift;
    return String.fromCharCode(65 + (((index + delta) % 26) + 26) % 26);
  }
  return ch;
}

export function encryptSecret(secret: string, scheme: ImmersiveScheme): string {
  return Array.from(normalizeSecret(secret), (ch) => encryptChar(ch, scheme)).join('');
}

function isDigitRule(value: unknown): value is DigitRule {
  if (!value || typeof value !== 'object') return false;
  const rule = value as Record<string, unknown>;
  if (typeof rule.b !== 'number' || !Number.isInteger(rule.b) || rule.b < 1 || rule.b > 9) return false;
  if (rule.kind === 'square') return true;
  if (rule.kind === 'mul') {
    return typeof rule.a === 'number' && Number.isInteger(rule.a) && rule.a >= 2 && rule.a <= 4;
  }
  return false;
}

function isLetterRule(value: unknown): value is LetterRule {
  if (!value || typeof value !== 'object') return false;
  const rule = value as Record<string, unknown>;
  return (rule.direction === 'right' || rule.direction === 'left')
    && typeof rule.shift === 'number'
    && Number.isInteger(rule.shift)
    && rule.shift >= 2
    && rule.shift <= 7;
}

export function isScheme(value: unknown): value is ImmersiveScheme {
  if (!value || typeof value !== 'object') return false;
  const scheme = value as { digit?: unknown; letter?: unknown };
  return isDigitRule(scheme.digit) && isLetterRule(scheme.letter);
}

export function schemeEqual(a: ImmersiveScheme | null | undefined, b: ImmersiveScheme | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.digit.kind !== b.digit.kind || a.letter.direction !== b.letter.direction || a.letter.shift !== b.letter.shift) return false;
  if (a.digit.kind === 'mul' && b.digit.kind === 'mul') {
    return a.digit.a === b.digit.a && a.digit.b === b.digit.b;
  }
  return a.digit.b === b.digit.b;
}

export type RandomSource = () => number;

function pick<T>(items: readonly T[], random: RandomSource): T {
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)));
  return items[index];
}

function randomScheme(random: RandomSource): ImmersiveScheme {
  const digit: DigitRule = random() < 0.5
    ? { kind: 'mul', a: pick(MUL_FACTORS, random), b: pick(ADDENDS, random) }
    : { kind: 'square', b: pick(ADDENDS, random) };
  const letter: LetterRule = {
    direction: random() < 0.5 ? 'right' : 'left',
    shift: pick(LETTER_SHIFTS, random),
  };
  return { digit, letter };
}

export function drawScheme(previous?: ImmersiveScheme | null, random: RandomSource = Math.random): ImmersiveScheme {
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = randomScheme(random);
    if (!previous || !schemeEqual(candidate, previous)) return candidate;
    if (attempt === 7) {
      return {
        ...candidate,
        letter: { ...candidate.letter, shift: candidate.letter.shift === 7 ? 2 : candidate.letter.shift + 1 },
      };
    }
  }
  return randomScheme(random);
}
