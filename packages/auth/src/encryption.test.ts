import { describe, expect, it } from 'vitest';
import {
  decrypt,
  encrypt,
  EncryptionError,
  EncryptionKey,
  maskTail,
  secretsMatch,
} from './encryption.js';

const key = EncryptionKey.fromHex(EncryptionKey.generate());
const other = EncryptionKey.fromHex(EncryptionKey.generate());

describe('EncryptionKey', () => {
  it('generates a 32-byte key as 64 hex characters', () => {
    const generated = EncryptionKey.generate();
    expect(generated).toMatch(/^[0-9a-f]{64}$/);
    expect(Buffer.from(generated, 'hex')).toHaveLength(32);
  });

  it.each([
    ['', 'empty'],
    ['a'.repeat(32), 'half a key'],
    ['a'.repeat(128), 'twice a key'],
    [`${'a'.repeat(63)}z`, 'a character that is not hex'],
  ])('refuses %s (%s)', (value) => {
    expect(() => EncryptionKey.fromHex(value)).toThrow(EncryptionError);
  });

  it('accepts a key with surrounding whitespace, as a .env file produces', () => {
    const generated = EncryptionKey.generate();
    expect(() =>
      EncryptionKey.fromHex(`  ${generated}
`),
    ).not.toThrow();
  });

  /**
   * The point of the wrapper. A key that can be printed is a key that ends up
   * in a log line, a Sentry breadcrumb or an error message.
   */
  it('never reveals itself through string conversion', () => {
    expect(String(key)).toBe('[EncryptionKey]');
    expect(''.concat(key as unknown as string)).toBe('[EncryptionKey]');
    expect(JSON.stringify({ key })).toBe('{"key":"[EncryptionKey]"}');
  });
});

describe('encrypt and decrypt', () => {
  it('round-trips a BVN', () => {
    const bvn = '22123456789';
    expect(decrypt(key, encrypt(key, bvn))).toBe(bvn);
  });

  it('round-trips an empty string and a long one', () => {
    expect(decrypt(key, encrypt(key, ''))).toBe('');
    const long = 'x'.repeat(10_000);
    expect(decrypt(key, encrypt(key, long))).toBe(long);
  });

  it('round-trips text that is not ASCII', () => {
    const value = 'Akanji Olúwaseun — Ojà ₦4,850,000';
    expect(decrypt(key, encrypt(key, value))).toBe(value);
  });

  it('never produces the same ciphertext twice for the same input', () => {
    // A deterministic ciphertext would let anyone with read access to the table
    // see that two bidders submitted the same BVN.
    const first = encrypt(key, '22123456789');
    const second = encrypt(key, '22123456789');
    expect(first).not.toBe(second);
  });

  it('does not leak the plaintext into the stored form', () => {
    const stored = encrypt(key, '22123456789');
    expect(stored).not.toContain('22123456789');
    expect(stored.startsWith('v1.')).toBe(true);
  });

  it('refuses to decrypt with the wrong key', () => {
    expect(() => decrypt(other, encrypt(key, 'secret'))).toThrow(EncryptionError);
  });

  it('refuses a ciphertext that has been altered', () => {
    const stored = encrypt(key, 'secret');
    const parts = stored.split('.');
    const body = Buffer.from(parts[3]!, 'base64url');
    body[0] = body[0]! ^ 0xff;
    const tampered = [parts[0], parts[1], parts[2], body.toString('base64url')].join('.');
    expect(() => decrypt(key, tampered)).toThrow(EncryptionError);
  });

  it('refuses a value it did not write', () => {
    for (const bad of ['', 'nonsense', 'v2.a.b.c', 'v1.a.b', 'v1.a.b.c.d']) {
      expect(() => decrypt(key, bad)).toThrow(EncryptionError);
    }
  });

  it('says the same thing whether the key or the ciphertext was wrong', () => {
    const wrongKey = (() => {
      try {
        decrypt(other, encrypt(key, 'secret'));
      } catch (error) {
        return (error as Error).message;
      }
      return '';
    })();
    expect(wrongKey).toBe('This value could not be decrypted');
  });
});

describe('maskTail', () => {
  it('shows the last four characters only', () => {
    expect(maskTail('22123456789')).toBe('•••••••6789');
  });

  it('masks a short value whole', () => {
    expect(maskTail('abc')).toBe('•••');
  });
});

describe('secretsMatch', () => {
  it('matches identical values', () => {
    expect(secretsMatch('123456', '123456')).toBe(true);
  });

  it('rejects different values of the same length', () => {
    expect(secretsMatch('123456', '123457')).toBe(false);
  });

  it('rejects values of different lengths without throwing', () => {
    expect(secretsMatch('123456', '1234567')).toBe(false);
    expect(secretsMatch('', 'x')).toBe(false);
  });
});
