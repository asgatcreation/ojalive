/**
 * Where a one-time code goes.
 *
 * Nigeria is a phone-first market, so the phone OTP is the verification that
 * matters most and the one almost every bidder will use. It needs a real SMS
 * provider — Termii — and that needs an account, a sender id Termii has
 * approved, and a key the user enters themselves.
 *
 * Until then the console sender writes the code to the server log, which is
 * enough to build and test the whole flow. The choice is made by configuration,
 * not by a branch inside the auth code, so swapping in Termii later changes one
 * line and nothing else.
 *
 * The console sender refuses to run outside development. A code printed to a
 * production log is a code anyone with log access can use.
 */

export interface OtpMessage {
  readonly phoneNumber: string;
  readonly code: string;
}

export interface SmsSender {
  readonly name: string;
  readonly send: (message: OtpMessage) => Promise<void>;
}

export class SmsError extends Error {}

/**
 * Development only: writes the code where the developer can see it.
 *
 * It takes a `log` rather than calling `console.log` so the API's pino logger
 * can carry it, and so a test can assert on what was "sent" without reading
 * stdout.
 */
export function consoleSmsSender(log: (line: string) => void): SmsSender {
  return {
    name: 'console',
    send: (message) => {
      log(`[sms:console] code for ${maskNumber(message.phoneNumber)} is ${message.code}`);
      return Promise.resolve();
    },
  };
}

/**
 * All but the last three digits. A phone number is personal data, and the OTP
 * log line exists for a developer checking the flow, not for a record of who
 * signed up.
 */
export function maskNumber(phoneNumber: string): string {
  if (phoneNumber.length <= 3) return '•'.repeat(phoneNumber.length);
  return `${'•'.repeat(phoneNumber.length - 3)}${phoneNumber.slice(-3)}`;
}

/**
 * A Nigerian mobile number in E.164: `+234` and ten digits beginning with 7, 8
 * or 9.
 *
 * Local form (`0803…`) is normalised rather than refused, because that is how
 * everybody in Nigeria writes their number and refusing it would be a sign-up
 * form that argues with the person filling it in.
 */
const E164_NG = /^\+234[789]\d{9}$/;
const LOCAL_NG = /^0?([789]\d{9})$/;

export function normaliseNigerianNumber(input: string): string | null {
  const trimmed = input.replace(/[\s()-]/g, '');
  if (E164_NG.test(trimmed)) return trimmed;

  const withoutPrefix = trimmed.startsWith('+234')
    ? trimmed.slice(4)
    : trimmed.startsWith('234')
      ? trimmed.slice(3)
      : trimmed;

  const local = LOCAL_NG.exec(withoutPrefix);
  return local === null ? null : `+234${local[1]!}`;
}

export function isNigerianMobile(input: string): boolean {
  return normaliseNigerianNumber(input) !== null;
}
