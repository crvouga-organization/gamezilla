import { expect, test } from 'bun:test';
import { AUTH_TOPIC_MAP } from '@product/auth-shared/topic-map';

const ctx = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: null,
  isAnon: true,
};

test('a change to an account is told to the person it belongs to', () => {
  expect(AUTH_TOPIC_MAP.auth_users.topics({ id: 'bob' }, ctx)).toEqual([
    'user:bob',
  ]);
  for (const table of [
    'auth_devices',
    'auth_account_devices',
    'auth_external_accounts',
  ] as const)
    expect(AUTH_TOPIC_MAP[table].topics({ user_id: 'bob' }, ctx)).toEqual([
      'user:bob',
    ]);
});

test('a change that names nobody is told to whoever made it', () => {
  expect(AUTH_TOPIC_MAP.auth_users.topics({}, ctx)).toEqual(['user:alice']);
  expect(AUTH_TOPIC_MAP.auth_devices.topics({}, ctx)).toEqual(['user:alice']);
});
