import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  createPushSender,
  type Push,
} from '@platform/web-push-server/push-sender';
import { createPushService, openBrowser } from './push-service';

const NOW_MS = Date.UTC(2026, 11, 28);

async function sending(
  fetch: HttpFetch | null,
  service = 'https://fcm.googleapis.com/fcm/send'
) {
  const { clock, timers } = createHarnessClock({ startMs: NOW_MS });
  const browser = await openBrowser(service);
  const carrier = createPushService(browser);
  let secret = 'the secret of this server';
  let ids = 0;
  const sender = createPushSender({
    secret: async () => secret,
    contact: 'https://example.com',
    fetch: fetch ?? carrier.fetch,
    timers,
    clock,
    createId: () => `id-${++ids}`,
  });
  return {
    clock,
    endpoint: browser.address.endpoint,
    received: carrier.received,
    serverKey: sender.serverKey,
    changeSecret: (next: string) => {
      secret = next;
    },
    send: (push: Partial<Push> = {}) =>
      sender
        .send({
          to: browser.address,
          about: 'your turn in game 1',
          urgent: false,
          keptForMs: 60_000,
          text: '{"title":"Your turn"}',
          ...push,
        })
        .catch((error: unknown) => String(error)),
  };
}

test('a push can be read by the browser it is for, and is signed for the service that carries it', async () => {
  const { send, received, serverKey } = await sending(
    null,
    'https://web.push.apple.com'
  );
  expect(await send({ text: 'Your turn, José ♟' })).toBe('sent');
  const [push, ...others] = received;
  expect(others).toEqual([]);
  expect(push?.text).toBe('Your turn, José ♟');
  expect(push?.signedBy).toBe(await serverKey());
  expect(push?.claims).toEqual({
    aud: 'https://web.push.apple.com',
    exp: NOW_MS / 1_000 + 12 * 3_600,
    sub: 'https://example.com',
  });
});

test('a push says how long it is worth keeping, and whether it can wait', async () => {
  const { send, received } = await sending(null);
  await send({ keptForMs: 90_500 });
  await send({ urgent: true });
  expect(
    received.map(({ headers }) => [headers.get('ttl'), headers.get('urgency')])
  ).toEqual([
    ['90', 'normal'],
    ['60', 'high'],
  ]);
  expect(received[0]?.headers.get('content-encoding')).toBe('aes128gcm');
});

test('a newer push replaces an older one about the same thing only', async () => {
  const { send, received } = await sending(null);
  await send();
  await send({ text: 'later' });
  await send({ about: 'your turn in game 2' });
  const [first, second, other] = received.map(({ headers }) =>
    headers.get('topic')
  );
  expect(first).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect(second).toBe(first ?? '');
  expect(other).not.toBe(first ?? '');
});

test('a new server secret gives a new server key, and pushes are signed with it', async () => {
  const { send, received, serverKey, changeSecret } = await sending(null);
  const before = await serverKey();
  changeSecret('another secret');
  const after = await serverKey();
  expect(after).not.toBe(before);
  await send();
  expect(received[0]?.signedBy).toBe(after);
});

test.each([
  [200, 'sent'],
  [201, 'sent'],
  [202, 'sent'],
  [404, 'gone'],
  [410, 'gone'],
])('an answer of %d means %s', async (status, outcome) => {
  const { send } = await sending(async () => new Response(null, { status }));
  expect(await send()).toBe(outcome);
});

test.each([400, 403, 413, 429, 500])(
  'an answer of %d is a failure that names the service and never the address',
  async (status) => {
    const { send, endpoint } = await sending(
      async () => new Response('details', { status })
    );
    const failure = await send();
    expect(failure).toContain(
      `fcm.googleapis.com refused a push with ${status}`
    );
    expect(failure).not.toContain(new URL(endpoint).pathname);
  }
);

test('a service that does not answer is given five seconds', async () => {
  const asked = Promise.withResolvers<void>();
  const { send, clock } = await sending(() => {
    asked.resolve();
    return new Promise<Response>(() => undefined);
  });
  let failure: string | null = null;
  const sent = send().then((outcome) => {
    failure = outcome;
  });
  await asked.promise;
  clock.advance(4_999);
  await Promise.resolve();
  expect(failure).toBeNull();
  clock.advance(1);
  await sent;
  expect(String(failure)).toContain('did not answer in time');
});
