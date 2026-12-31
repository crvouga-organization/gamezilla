import { describe, expect, test } from 'bun:test';
import {
  InboxChoiceRefused,
  inboxChoiceFailure,
} from '@product/notifications-client/inbox-choice-failure';

describe('why an inbox choice did not happen', () => {
  // regression: notifications-refusal-called-connection-missing
  test('the inbox saying no is a refusal, not a missing connection', () => {
    const refusal = new InboxChoiceRefused(
      'NOTIFICATIONS_NOT_FOUND',
      'Notification not found'
    );
    expect(inboxChoiceFailure(refusal, () => true)).toBe('refused');
    expect(inboxChoiceFailure(refusal, () => false)).toBe('refused');
  });

  test('a choice that needs a connection and had none is a missing connection', () => {
    const offline = new InboxChoiceRefused(
      'OFFLINE',
      'This action needs a connection.'
    );
    expect(inboxChoiceFailure(offline, () => true)).toBe('connection-missing');
    expect(inboxChoiceFailure(offline, () => false)).toBe('connection-missing');
  });

  test('an unexplained failure is a missing connection only while offline', () => {
    const unexplained = new Error(
      'Notification action accept ended unresolved'
    );
    expect(inboxChoiceFailure(unexplained, () => true)).toBe('failed');
    expect(inboxChoiceFailure(unexplained, () => false)).toBe(
      'connection-missing'
    );
  });
});
