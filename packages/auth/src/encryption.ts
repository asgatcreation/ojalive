/**
 * Encryption for the things the NDPA 2023 says we must not keep in the clear:
 * an ID document reference, a BVN.
 *
 * AES-256-GCM, because the tag means a row that has been tampered with fails to
 * decrypt rather than decrypting to something else. The nonce is random per
 * call and stored beside the ciphertext — it is not a secret, it only has to be
 * unique, and reusing one with GCM is the mistake that breaks the cipher.
 *
 * The stored form is `v1.<nonce>.<tag>.<ciphertext>`, all base64url. The
 * version prefix is there so a future key rotation or algorithm change can read
 * old rows instead of orphaning them.
 */

import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const PREFIX = 'v1';

export class EncryptionError extends Error {}

/**
 * A 32-byte key, read from `FIELD_ENCRYPTION_KEY` as 64 hex characters — the
 * form `.env.example` has always asked for.
 *
 * Wrapped in a class rather than passed as a bare `Buffer` so that it cannot be
 * confused with the data, and so a key can never be stringified into a log: the
 * only thing `toString` gives back is the word that follows.
 */
export class EncryptionKey {
  readonly #bytes: Buffer;

  private constructor(bytes: Buffer) {
    this.#bytes = bytes;
  }

  static fromHex(value: string): EncryptionKey {
    const trimmed = value.trim();
    // `Buffer.from` stops at the first character that is not hex rather than
    // failing, so a typo would quietly produce a short key. The shape is
    // checked first.
    if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      throw new EncryptionError(
        'FIELD_ENCRYPTION_KEY must be 64 hex characters (32 bytes). ' +
          'Generate one with the command in .env.example.',
      );
    }
    return new EncryptionKey(Buffer.from(trimmed, 'hex'));
  }

  /** A fresh key, in the form `.env` wants. */
  static generate(): string {
    return randomBytes(32).toString('hex');
  }

  /** Only `encrypt` and `decrypt` below may see the bytes. */
  get materialForCipher(): Buffer {
    return this.#bytes;
  }

  toString(): string {
    return '[EncryptionKey]';
  }

  toJSON(): string {
    return '[EncryptionKey]';
  }
}

export function encrypt(key: EncryptionKey, plaintext: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key.materialForCipher, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PREFIX,
    nonce.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function decrypt(key: EncryptionKey, stored: string): string {
  const parts = stored.split('.');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new EncryptionError('This value was not written by this encryption scheme');
  }
  const [, nonceRaw, tagRaw, ciphertextRaw] = parts;
  const nonce = Buffer.from(nonceRaw!, 'base64url');
  const tag = Buffer.from(tagRaw!, 'base64url');
  if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) {
    throw new EncryptionError('This value is the right shape but the wrong size');
  }

  const decipher = createDecipheriv(ALGORITHM, key.materialForCipher, nonce);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextRaw!, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    // Deliberately vague. Telling a caller whether the tag or the key was wrong
    // tells an attacker the same thing.
    throw new EncryptionError('This value could not be decrypted');
  }
}

/**
 * The last four characters of a sensitive value, for an admin queue. Anything
 * shorter than five characters is masked whole.
 */
export function maskTail(value: string): string {
  if (value.length <= 4) return '•'.repeat(value.length);
  return `${'•'.repeat(Math.min(8, value.length - 4))}${value.slice(-4)}`;
}

/**
 * Constant-time comparison, for the places where a `===` on a secret leaks its
 * prefix through timing — comparing an OTP, or a bid token.
 */
export function secretsMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  // `timingSafeEqual` throws on a length mismatch, which would itself be a
  // timing signal, so the lengths are compared first and the comparison is
  // still run against a value of the right size.
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}
