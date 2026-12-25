import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type EmailLinkRefusal = 'invalid_address' | 'throttled' | 'unavailable';

const EMAIL_LINK_REFUSALS: readonly EmailLinkRefusal[] = [
  'invalid_address',
  'throttled',
  'unavailable',
];

export class EmailLinkRefusedError extends Error {
  constructor(
    readonly refusal: EmailLinkRefusal,
    message: string
  ) {
    assert.enum(
      refusal,
      EMAIL_LINK_REFUSALS,
      'email link refusal must be a supported refusal reason'
    );
    assert.string(message, 'email link refusal message must be a string');
    super(message);
    this.name = 'EmailLinkRefusedError';
  }
}
