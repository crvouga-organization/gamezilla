import { describe, expect, test } from 'bun:test';
import { notificationOutcome } from '../src/notification-outcome';

describe('the result a notification action names', () => {
  test('a known business outcome is retained', () => {
    expect(notificationOutcome({ soundKey: 'friend-request-accepted' })).toBe(
      'friend-request-accepted'
    );
  });

  test('presentation instructions are never accepted as business outcomes', () => {
    expect(
      notificationOutcome({ soundKey: 'press-destructive' })
    ).toBeUndefined();
  });

  test('an action that names nothing plays the generic success', () => {
    expect(notificationOutcome({})).toBeUndefined();
    expect(notificationOutcome(undefined)).toBeUndefined();
  });

  test('a sound id stored by an earlier version is not a cue and is ignored', () => {
    expect(
      notificationOutcome({ soundKey: 'social.friendRequestAccepted' })
    ).toBeUndefined();
  });
});
