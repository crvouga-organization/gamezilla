import { assert } from '@platform/assert-shared/singleton';

export type InboxChoiceFailure = 'connection-missing' | 'refused' | 'failed';

const OFFLINE_REFUSAL_CODE = 'OFFLINE';

export class InboxChoiceRefused extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    assert.string(code, 'refusal code must be a string');
    assert.string(message, 'refusal message must be a string');
    super(message, options);
    this.name = 'InboxChoiceRefused';
    this.code = code;
  }
}

export function inboxConnectionLost(cause: unknown): InboxChoiceRefused {
  return new InboxChoiceRefused(
    OFFLINE_REFUSAL_CODE,
    'The connection was lost while answering an inbox item.',
    { cause }
  );
}

export function inboxChoiceFailure(
  error: unknown,
  online?: () => boolean
): InboxChoiceFailure {
  if (error instanceof InboxChoiceRefused)
    return error.code === OFFLINE_REFUSAL_CODE
      ? 'connection-missing'
      : 'refused';
  return online?.() === false ? 'connection-missing' : 'failed';
}
