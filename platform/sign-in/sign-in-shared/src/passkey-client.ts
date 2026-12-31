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
  clear(): void;
};

export interface PasskeyClient {
  readonly unsavedRecoveryCode: UnsavedRecoveryCode;
  createAccount(label: string): Promise<void>;
  signIn(): Promise<void>;
  connect(label: string): Promise<void>;
  recover(code: string): Promise<void>;
  renewRecoveryCode(): Promise<void>;
}
