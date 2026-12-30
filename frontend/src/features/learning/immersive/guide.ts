// 解密指南完全由本轮抽到的方案生成；示例密文由同一个 encryptChar 推导。

import { encryptChar, encryptSecret, normalizeSecret, type ImmersiveScheme } from './strategy';

export interface GuideStep {
  index: number;
  input: string;
  output: string;
  note: string;
}

export interface GuideRule {
  title: string;
  text: string;
}

export interface GuideExample {
  secret: string;
  ciphertext: string;
  steps: GuideStep[];
}

export interface Guide {
  intro: string;
  digit: GuideRule;
  letter: GuideRule;
  sample: GuideExample;
}

const SAMPLE_SECRETS = ['B4M8T2', 'K3R9D5', 'M2T7Q4', 'C6N3V8', 'P5H2X9'];

function digitRule(scheme: ImmersiveScheme): GuideRule {
  const rule = scheme.digit;
  if (rule.kind === 'mul') {
    const raw = 7 * rule.a + rule.b;
    return {
      title: '数字位 · 乘加取个位',
      text: `遇到数字 d：先算 d × ${rule.a}，再加 ${rule.b}，只保留个位。例如 d = 7：7 × ${rule.a} = ${7 * rule.a}，${7 * rule.a} + ${rule.b} = ${raw}，个位是 ${raw % 10}。`,
    };
  }
  const raw = 49 + rule.b;
  return {
    title: '数字位 · 平方加取个位',
    text: `遇到数字 d：先算 d × d，再加 ${rule.b}，只保留个位。例如 d = 7：7 × 7 = 49，49 + ${rule.b} = ${raw}，个位是 ${raw % 10}。`,
  };
}

function letterRule(scheme: ImmersiveScheme): GuideRule {
  const { direction, shift } = scheme.letter;
  const right = direction === 'right';
  const title = `字母位 · 凯撒${right ? '右移' : '左移'} ${shift} 位`;
  const counting = right ? '向后' : '向前';
  const boundary = right ? 'A → B 算 1 位，Z 之后再回到 A' : 'A → Z 算 1 位，A 之前回到 Z';
  const fromA = encryptChar('A', scheme);
  const fromZ = encryptChar('Z', scheme);
  return {
    title,
    text: `遇到字母：按字母表顺序${counting}数 ${shift} 位（${boundary}）。例如 A → ${fromA}，Z → ${fromZ}。`,
  };
}

function stepFor(ch: string, scheme: ImmersiveScheme): { output: string; note: string } {
  const output = encryptChar(ch, scheme);
  if (/[0-9]/.test(ch)) {
    const digit = Number(ch);
    const rule = scheme.digit;
    if (rule.kind === 'mul') {
      return { output, note: `${digit} × ${rule.a} + ${rule.b} = ${digit * rule.a + rule.b}，取个位 ${output}` };
    }
    return { output, note: `${digit} × ${digit} + ${rule.b} = ${digit * digit + rule.b}，取个位 ${output}` };
  }
  const side = scheme.letter.direction === 'right' ? '右' : '左';
  return { output, note: `${ch} 向${side}数 ${scheme.letter.shift} 位 → ${output}` };
}

export function buildGuide(scheme: ImmersiveScheme, actualSecret: string): Guide {
  const secret = normalizeSecret(actualSecret);
  const actualCipher = encryptSecret(secret, scheme);
  const sampleSecret = SAMPLE_SECRETS.find((candidate) => (
    candidate !== secret && encryptSecret(candidate, scheme) !== actualCipher
  )) ?? SAMPLE_SECRETS[0];
  const steps = Array.from(sampleSecret, (ch, index) => {
    const { output, note } = stepFor(ch, scheme);
    return { index: index + 1, input: ch, output, note };
  });
  return {
    intro: '密文和原文都是 6 位，从左到右逐位对应，每一位单独计算、互不影响。字母位的结果仍是大写字母，数字位的结果仍是 0～9 的数字。',
    digit: digitRule(scheme),
    letter: letterRule(scheme),
    sample: {
      secret: sampleSecret,
      ciphertext: encryptSecret(sampleSecret, scheme),
      steps,
    },
  };
}
