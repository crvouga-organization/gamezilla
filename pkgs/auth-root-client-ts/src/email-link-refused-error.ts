export type EmailLinkRefusal = 'invalid_address' | 'throttled' | 'unavailable';

export class EmailLinkRefusedError extends Error {
  constructor(
    readonly refusal: EmailLinkRefusal,
    message: string
  ) {
    super(message);
    this.name = 'EmailLinkRefusedError';
  }
}
