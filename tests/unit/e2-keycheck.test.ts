import { describe, expect, it } from 'vitest';
import { cleanApiKey, keyIssue } from '@/features/settings/account/keyCheck';
import { nextRadioIndex } from '@/features/settings/ui';
import { familyTint, formatCostRange, formatMoney, formatPrice, shortModelName } from '@/features/settings/format';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz_0123456789-ABCDEFG';

describe('cleanApiKey', () => {
  it('strips what people copy along with a key', () => {
    expect(cleanApiKey(`  ${KEY}\n`)).toBe(KEY);
    expect(cleanApiKey(`"${KEY}"`)).toBe(KEY);
    expect(cleanApiKey(`'${KEY}';`)).toBe(KEY);
    expect(cleanApiKey(`\`${KEY}\``)).toBe(KEY);
    expect(cleanApiKey(`ANTHROPIC_API_KEY=${KEY}`)).toBe(KEY);
    expect(cleanApiKey(`export ANTHROPIC_API_KEY="${KEY}"`)).toBe(KEY);
    expect(cleanApiKey(`x-api-key: ${KEY}`)).toBe(KEY);
    expect(cleanApiKey(`Bearer ${KEY}`)).toBe(KEY);
  });

  it('leaves a clean key and empty input alone', () => {
    expect(cleanApiKey(KEY)).toBe(KEY);
    expect(cleanApiKey('')).toBe('');
  });
});

describe('keyIssue', () => {
  it('is happy with a normal API key, wrapped or not', () => {
    expect(keyIssue(KEY)).toBeNull();
    expect(keyIssue(`ANTHROPIC_API_KEY="${KEY}"`)).toBeNull();
    expect(keyIssue('')).toBeNull();
    expect(keyIssue('   ')).toBeNull();
  });

  it('spots keys that cannot run research', () => {
    expect(keyIssue('sk-ant-admin01-abcdefghijklmnopqrstuvwxyz')).toMatchObject({ tone: 'danger' });
    expect(keyIssue('sk-ant-oat01-abcdefghijklmnopqrstuvwxyz')).toMatchObject({ tone: 'danger' });
  });

  it('warns about keys that look wrong', () => {
    expect(keyIssue('sk-proj-abcdefghijklmnopqrstuvwxyz')?.message).toContain('sk-ant-');
    expect(keyIssue('sk-ant-api03-short')?.message).toContain('incomplete');
    expect(keyIssue(`${KEY.slice(0, 20)} ${KEY.slice(20)}`)?.message).toContain('spaces');
    for (const k of ['sk-proj-abcdefghijklmnopqrstuvwxyz', 'sk-ant-api03-short']) expect(keyIssue(k)?.tone).toBe('warning');
  });
});

describe('nextRadioIndex', () => {
  it('moves with arrows and wraps around', () => {
    expect(nextRadioIndex('ArrowRight', 0, 3)).toBe(1);
    expect(nextRadioIndex('ArrowDown', 2, 3)).toBe(0);
    expect(nextRadioIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(nextRadioIndex('ArrowUp', 1, 3)).toBe(0);
  });

  it('jumps to the ends and ignores other keys', () => {
    expect(nextRadioIndex('Home', 2, 4)).toBe(0);
    expect(nextRadioIndex('End', 0, 4)).toBe(3);
    expect(nextRadioIndex('Enter', 1, 4)).toBeNull();
    expect(nextRadioIndex('ArrowRight', 0, 0)).toBeNull();
  });

  it('treats an unknown current value as the first option', () => {
    expect(nextRadioIndex('ArrowRight', -1, 4)).toBe(1);
  });
});

describe('format helpers', () => {
  it('formats prices and ranges', () => {
    expect(formatPrice(4)).toBe('$4');
    expect(formatPrice(0.1)).toBe('$0.10');
    expect(formatPrice(2.5)).toBe('$2.50');
    expect(formatCostRange({ low: 0.5, high: 1.25 })).toBe('$0.50–$1.25');
    expect(formatCostRange({ low: 12.3, high: 40 })).toBe('$12.30–$40.00');
  });

  it('shows money with cents, whole dollars from $1,000', () => {
    expect(formatMoney(0)).toBe('$0.00');
    expect(formatMoney(-3)).toBe('$0.00');
    expect(formatMoney(Number.NaN)).toBe('$0.00');
    expect(formatMoney(0.004)).toBe('<$0.01');
    expect(formatMoney(14.8)).toBe('$14.80');
    expect(formatMoney(999.994)).toBe('$999.99');
    expect(formatMoney(1234.5)).toBe('$1,235');
  });

  it('shortens model names and tints families', () => {
    expect(shortModelName('Claude Opus 5.5')).toBe('Opus 5.5');
    expect(shortModelName('Custom model')).toBe('Custom model');
    expect(familyTint('opus')).toMatch(/^linear-gradient\(/);
    expect(familyTint('opus')).not.toBe(familyTint('haiku'));
  });
});
