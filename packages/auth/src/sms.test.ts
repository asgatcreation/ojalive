import { describe, expect, it, vi } from 'vitest';
import { consoleSmsSender, isNigerianMobile, maskNumber, normaliseNigerianNumber } from './sms.js';

describe('normaliseNigerianNumber', () => {
  it.each([
    ['08031234567', '+2348031234567'],
    ['8031234567', '+2348031234567'],
    ['+2348031234567', '+2348031234567'],
    ['2348031234567', '+2348031234567'],
    ['0803 123 4567', '+2348031234567'],
    ['0803-123-4567', '+2348031234567'],
    ['(0803) 123 4567', '+2348031234567'],
    ['07011234567', '+2347011234567'],
    ['09011234567', '+2349011234567'],
  ])('turns %s into %s', (input, expected) => {
    expect(normaliseNigerianNumber(input)).toBe(expected);
  });

  it.each([
    ['', 'empty'],
    ['0612345678', 'a network code Nigeria does not use'],
    ['080312345678', 'one digit too many'],
    ['0803123456', 'one digit too few'],
    ['+447700900000', 'a British number'],
    ['0803123456a', 'a letter in it'],
  ])('refuses %s (%s)', (input) => {
    expect(normaliseNigerianNumber(input)).toBeNull();
    expect(isNigerianMobile(input)).toBe(false);
  });

  it('is idempotent', () => {
    const once = normaliseNigerianNumber('08031234567');
    expect(normaliseNigerianNumber(once!)).toBe(once);
  });
});

describe('maskNumber', () => {
  it('leaves only the last three digits', () => {
    expect(maskNumber('+2348031234567')).toBe('•••••••••••567');
  });

  it('masks a very short value entirely', () => {
    expect(maskNumber('12')).toBe('••');
  });
});

describe('consoleSmsSender', () => {
  it('writes the code and never the whole number', async () => {
    const lines: string[] = [];
    const sender = consoleSmsSender((line) => lines.push(line));
    await sender.send({ phoneNumber: '+2348031234567', code: '123456' });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('123456');
    expect(lines[0]).not.toContain('8031234567');
    expect(lines[0]).toContain('567');
  });

  it('names itself, so a log says which sender ran', () => {
    expect(consoleSmsSender(vi.fn()).name).toBe('console');
  });
});
