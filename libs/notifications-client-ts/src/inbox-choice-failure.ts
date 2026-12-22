import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type InboxChoiceFailure = 'connection-missing' | 'refused' | 'failed';

const OFFLINE_REFUSAL_CODE = 'OFFLINE';

export class InboxChoiceRefused extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    assert.string(code, 'refusal code must be a string');
    assert.string(message, 'refusal message must be a string');
    super(message);
    this.name = 'InboxChoiceRefused';
    this.code = code;
  }
}

export function inboxChoiceFailure(
  error: unknown,
  online: boolean
): InboxChoiceFailure {
  if (error instanceof InboxChoiceRefused)
    return error.code === OFFLINE_REFUSAL_CODE
      ? 'connection-missing'
      : 'refused';
  return online ? 'failed' : 'connection-missing';
}
