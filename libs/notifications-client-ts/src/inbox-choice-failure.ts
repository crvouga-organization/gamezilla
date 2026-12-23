import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { OperationOutcome } from '@pkgs/sync-engine-results-shared-ts/operation-outcome';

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
  connectivity: 'online' | 'offline'
): InboxChoiceFailure {
  if (error instanceof InboxChoiceRefused)
    return error.code === OFFLINE_REFUSAL_CODE
      ? 'connection-missing'
      : 'refused';
  return connectivity === 'online' ? 'failed' : 'connection-missing';
}

export function inboxFailureOfOutcome(
  outcome: OperationOutcome<unknown> | null | undefined,
  connectivity: 'online' | 'offline'
): InboxChoiceFailure | null {
  if (outcome === null || outcome === undefined) return null;
  if (outcome.phase === 'rejected')
    return inboxChoiceFailure(
      new InboxChoiceRefused(outcome.code, outcome.message),
      connectivity
    );
  if (outcome.phase === 'unresolved' || outcome.phase === 'expired')
    return inboxChoiceFailure(new Error(outcome.phase), connectivity);
  return null;
}
