import { expect, test } from 'bun:test';
import {
  pubsubSocketUrl,
  sessionPubSubCredentials,
} from '@product/app-env-client/create-client-pubsub';

test('the synced live-update path opens on the API origin the device uses', () => {
  expect(pubsubSocketUrl('/api/pubsub', 'https://app.example.test')).toBe(
    'wss://app.example.test/api/pubsub'
  );
  expect(pubsubSocketUrl('/api/pubsub', 'http://127.0.0.1:8787/')).toBe(
    'ws://127.0.0.1:8787/api/pubsub'
  );
  expect(
    pubsubSocketUrl('wss://elsewhere.test/api/pubsub', 'https://app.test')
  ).toBe('wss://elsewhere.test/api/pubsub');
});

const LINK_FACTS = { syncProtocol: '4', anonId: 'device-1' };

test('the live link says which protocol the app speaks, and who is asking', async () => {
  const auth = {
    getDeviceId: () => 'device-1',
    getAccountId: () => 'account-1',
    getSessionToken: () => 'session-1',
  };
  const signedIn = sessionPubSubCredentials({
    auth,
    getFreshAuthToken: () => Promise.resolve('session-2'),
  });
  const guest = sessionPubSubCredentials({
    auth: { ...auth, getSessionToken: () => null },
  });

  expect(await signedIn(false)).toEqual({ ...LINK_FACTS, token: 'session-1' });
  expect(await signedIn(true)).toEqual({ ...LINK_FACTS, token: 'session-2' });
  expect(await guest(false)).toEqual(LINK_FACTS);
});
