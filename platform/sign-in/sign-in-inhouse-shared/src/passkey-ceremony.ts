export const PASSKEY_PURPOSES = [
  'create',
  'connect',
  'recover',
  'sign-in',
  'renew-code',
] as const;

export type PasskeyPurpose = (typeof PASSKEY_PURPOSES)[number];

export type RegisteringPurpose = Extract<
  PasskeyPurpose,
  'create' | 'connect' | 'recover'
>;

export function isPasskeyPurpose(raw: string): raw is PasskeyPurpose {
  return PASSKEY_PURPOSES.some((purpose) => purpose === raw);
}

export const PASSKEY_ERROR = {
  unknownPasskey: 'unknown_passkey',
  passkeyRefused: 'passkey_refused',
  recoveryCodeRefused: 'recovery_code_refused',
} as const;
