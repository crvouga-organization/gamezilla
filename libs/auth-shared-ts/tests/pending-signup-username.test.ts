import { describe, expect, test } from 'bun:test';
import {
  clearPendingSignupUsername,
  peekPendingSignupUsername,
  setPendingSignupUsername,
  sharePendingSignupUsername,
  takePendingSignupUsername,
} from '@libs/auth-shared-ts/pending-signup-username';

describe('pendingSignupUsername', () => {
  const owner = {};
  test('concurrent devices retain their own signup names', () => {
    // regression: signup-username-cross-device
    const alice = {};
    const bob = {};
    setPendingSignupUsername(alice, 'alice');
    setPendingSignupUsername(bob, 'bob');
    expect(takePendingSignupUsername(alice)).toBe('alice');
    expect(takePendingSignupUsername(bob)).toBe('bob');
    expect(takePendingSignupUsername(alice)).toBeNull();
  });

  test('a handle waits until the account is ready', () => {
    // regression: signup-username-before-account-ready
    const client = {};
    setPendingSignupUsername(client, 'alice');
    expect(peekPendingSignupUsername(client, null)).toBeNull();
    expect(peekPendingSignupUsername(client, 'verified-alice')).toBe('alice');
    expect(takePendingSignupUsername(client)).toBe('alice');
  });

  test('take clears the stored handle', () => {
    setPendingSignupUsername(owner, ' Alice_1 ');
    expect(peekPendingSignupUsername(owner, 'verified-owner')).toBe('Alice_1');
    expect(takePendingSignupUsername(owner)).toBe('Alice_1');
    expect(takePendingSignupUsername(owner)).toBeNull();
  });

  test('clear drops a pending handle', () => {
    setPendingSignupUsername(owner, 'alice');
    clearPendingSignupUsername(owner);
    expect(takePendingSignupUsername(owner)).toBeNull();
  });
});

test('nested clients share one pending name while other clients remain independent', () => {
  const owner = {};
  const client = {};
  const screen = {};
  const other = {};
  sharePendingSignupUsername(client, owner);
  sharePendingSignupUsername(screen, client);
  setPendingSignupUsername(screen, '  Alice_1  ');
  setPendingSignupUsername(other, 'Bob_2');
  expect(peekPendingSignupUsername(client, '')).toBeNull();
  expect(peekPendingSignupUsername(owner, 'alice')).toBe('Alice_1');
  expect(takePendingSignupUsername(client)).toBe('Alice_1');
  expect(takePendingSignupUsername(screen)).toBeNull();
  setPendingSignupUsername(owner, 'Alice_2');
  setPendingSignupUsername(screen, '   ');
  expect(takePendingSignupUsername(owner)).toBeNull();
  expect(takePendingSignupUsername(other)).toBe('Bob_2');
});

test('a cycle in signup wrappers rejects the write without changing the owner’s name', () => {
  const owner = {};
  const outer = {};
  const inner = {};
  setPendingSignupUsername(owner, 'Alice');
  sharePendingSignupUsername(outer, inner);
  sharePendingSignupUsername(inner, outer);
  expect(() => setPendingSignupUsername(outer, 'Bob')).toThrow('wrapper chain');
  sharePendingSignupUsername(inner, owner);
  expect(takePendingSignupUsername(outer)).toBe('Alice');
});
