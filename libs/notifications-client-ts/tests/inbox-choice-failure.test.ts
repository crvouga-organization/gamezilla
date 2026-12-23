import { describe, expect, test } from 'bun:test';
import {
  InboxChoiceRefused,
  inboxChoiceFailure,
  inboxFailureOfOutcome,
} from '@libs/notifications-client-ts/inbox-choice-failure';

describe('why an inbox choice did not happen', () => {
  // regression: notifications-refusal-called-connection-missing
  test('the inbox saying no is a refusal, not a missing connection', () => {
    const refusal = new InboxChoiceRefused(
      'NOTIFICATIONS_NOT_FOUND',
      'Notification not found'
    );
    expect(inboxChoiceFailure(refusal, 'online')).toBe('refused');
    expect(inboxChoiceFailure(refusal, 'offline')).toBe('refused');
  });

  test('a choice that needs a connection and had none is a missing connection', () => {
    const offline = new InboxChoiceRefused(
      'OFFLINE',
      'This action needs a connection.'
    );
    expect(inboxChoiceFailure(offline, 'online')).toBe('connection-missing');
    expect(inboxChoiceFailure(offline, 'offline')).toBe('connection-missing');
  });

  test('an unexplained failure is a missing connection only while offline', () => {
    const unexplained = new Error(
      'Notification action accept ended unresolved'
    );
    expect(inboxChoiceFailure(unexplained, 'online')).toBe('failed');
    expect(inboxChoiceFailure(unexplained, 'offline')).toBe(
      'connection-missing'
    );
  });
});

describe('what a notification action outcome tells the inbox', () => {
  test('a definitive refusal from the server is a refusal', () => {
    const outcome = {
      phase: 'rejected',
      code: 'NOTIFICATIONS_UNKNOWN_ACTION',
      message: 'Unknown notification action: accept',
    } as const;
    expect(inboxFailureOfOutcome(outcome, 'online')).toBe('refused');
    expect(inboxFailureOfOutcome(outcome, 'offline')).toBe('refused');
  });

  test('an action refused for want of a connection is a missing connection', () => {
    const outcome = {
      phase: 'rejected',
      code: 'OFFLINE',
      message: 'This action needs a connection.',
    } as const;
    expect(inboxFailureOfOutcome(outcome, 'online')).toBe('connection-missing');
  });

  test('an action whose outcome cannot be known is a failure while connected', () => {
    const unresolved = {
      phase: 'unresolved',
      reason: 'unknown_outcome',
    } as const;
    const expired = {
      phase: 'expired',
      result: { notificationId: 'n' },
    } as const;
    expect(inboxFailureOfOutcome(unresolved, 'online')).toBe('failed');
    expect(inboxFailureOfOutcome(expired, 'online')).toBe('failed');
    expect(inboxFailureOfOutcome(unresolved, 'offline')).toBe(
      'connection-missing'
    );
  });

  test('an action still on its way, or done, is not a failure', () => {
    expect(inboxFailureOfOutcome(undefined, 'online')).toBeNull();
    expect(inboxFailureOfOutcome(null, 'online')).toBeNull();
    expect(inboxFailureOfOutcome({ phase: 'queued' }, 'online')).toBeNull();
    expect(
      inboxFailureOfOutcome({ phase: 'accepted', executing: true }, 'online')
    ).toBeNull();
    expect(
      inboxFailureOfOutcome(
        { phase: 'retrying', reason: 'reconciling', attempts: 2, retryAtMs: 1 },
        'online'
      )
    ).toBeNull();
    expect(
      inboxFailureOfOutcome(
        { phase: 'succeeded', result: { notificationId: 'n' } },
        'online'
      )
    ).toBeNull();
  });
});
