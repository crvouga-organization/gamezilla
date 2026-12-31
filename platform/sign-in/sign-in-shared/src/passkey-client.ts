import { assert } from '@platform/assert-shared/singleton';

const PASSKEY_REFUSALS = [
  'unknown_passkey',
  'wrong_code',
  'unavailable',
  'refused',
] as const;

export type PasskeyRefusal = (typeof PASSKEY_REFUSALS)[number];

export class PasskeyRefusedError extends Error {
  constructor(readonly refusal: PasskeyRefusal) {
    assert.enum(
      refusal,
      PASSKEY_REFUSALS,
      'passkey refusal must be a supported refusal reason'
    );
    super(`passkey: ${refusal}`);
    this.name = 'PasskeyRefusedError';
  }
}

export type UnsavedRecoveryCode = {
  getSnapshot(): string | null;
  subscribe(listener: () => void): () => void;
  publish(code: string | null): void;
};

export type PasskeyAttempt =
  | { readonly purpose: 'create' | 'connect'; readonly name: string }
  | { readonly purpose: 'recover'; readonly code: string }
  | { readonly purpose: 'sign-in' | 'renew-code' };

export interface PasskeyClient {
  readonly unsavedRecoveryCode: UnsavedRecoveryCode;
  attempt(asked: PasskeyAttempt): Promise<void>;
}
