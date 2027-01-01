import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import {
  createBearerTokenStore,
  createInMemoryAuthClientStorage,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';

const KEY = 'myapp.auth.bearer';
const ALL = '/api/auth/sign-out-all';
const ONE = '/api/auth/sign-out';

async function signedInDevice() {
  const storage = createInMemoryAuthClientStorage();
  const bearerStore = createBearerTokenStore({ storage, storageKey: KEY });
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const requests: string[] = [];
  const time = createHarnessClock();
  const port = createInhouseAuthClient({
    baseURL: 'http://auth.test',
    callbackUrl: 'myapp://callback',
    ...time,
    bearerStore,
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      const bearer = new Headers(init?.headers).get('authorization');
      requests.push(`${path} ${bearer}`);
      if (path === '/api/auth/session') {
        const id = bearer === 'Bearer bob' ? 'bob' : 'alice';
        return Response.json({ user: { id } });
      }
      started.resolve();
      return reply.promise;
    },
  });
  await bearerStore.write('alice');
  await port.session.refresh();
  requests.length = 0;
  return { port, bearerStore, storage, started, reply, requests, ...time };
}

test.each(['bob', 'alice-again'])(
  'a late sign-out-everywhere reply leaves the replacement session %s alone',
  async (next) => {
    const { port, bearerStore, storage, started, reply, requests, clock } =
      await signedInDevice();
    const done = port.signOutEverywhere();
    await started.promise;
    await bearerStore.clear();
    await port.session.refresh();
    await bearerStore.write(next);
    await port.session.refresh();
    const replacement = port.session.getSnapshot();
    expect(replacement.session?.externalUserId).toBe(
      next === 'bob' ? 'bob' : 'alice'
    );

    reply.resolve(Response.json({ ok: true }));
    await done;

    expect(await port.getFreshToken()).toBe(next);
    expect(storage.getItem(KEY)).toBe(next);
    expect(port.session.getSnapshot()).toBe(replacement);
    expect(await bearerStore.pendingRevocations()).toEqual([]);
    expect(requests).toEqual([
      `${ALL} Bearer alice`,
      `/api/auth/session Bearer ${next}`,
    ]);
    expect(clock.pendingOneShotCount()).toBe(0);
  }
);

test('switching before the lazy sign-out operation loads never targets Bob', async () => {
  const { port, bearerStore, requests, reply } = await signedInDevice();
  const done = port.signOutEverywhere();
  await bearerStore.write('bob');
  reply.resolve(Response.json({ ok: true }));
  await done;
  expect(await port.getFreshToken()).toBe('bob');
  expect(requests).toEqual([]);
});

test('a pending single-device revocation cannot refresh or clear a new session', async () => {
  const { port, bearerStore, storage, started, reply, requests } =
    await signedInDevice();
  const done = port.signOut();
  await started.promise;
  expect(await port.getFreshToken()).toBeNull();
  expect(port.session.getSnapshot().session).toBeNull();
  await bearerStore.write('bob');
  reply.resolve(Response.json({ ok: true }));
  await done;
  expect(await port.getFreshToken()).toBe('bob');
  expect(storage.getItem(KEY)).toBe('bob');
  expect(await bearerStore.pendingRevocations()).toEqual([]);
  expect(requests).toEqual([`${ONE} Bearer alice`]);
});

test('a switch while saving a revocation leaves the new session intact', async () => {
  const { port, bearerStore, requests, reply } = await signedInDevice();
  const hold = bearerStore.holdRevocation;
  bearerStore.holdRevocation = async (token) => {
    await hold(token);
    await bearerStore.write('bob');
  };
  reply.resolve(Response.json({ ok: true }));
  await port.signOut();
  expect(await port.getFreshToken()).toBe('bob');
  expect(requests).toEqual([`${ONE} Bearer alice`]);
  expect(await bearerStore.pendingRevocations()).toEqual([]);
});

test('finishing a local clear cannot publish a sign-out over a new sign-in', async () => {
  const { port, bearerStore, reply, requests } = await signedInDevice();
  const clear = bearerStore.clear;
  bearerStore.clear = async () => {
    await clear();
    await bearerStore.write('bob');
    await port.session.refresh();
  };
  reply.resolve(Response.json({ ok: true }));
  await port.signOutEverywhere();
  expect(await port.getFreshToken()).toBe('bob');
  expect(port.session.getSnapshot().session?.externalUserId).toBe('bob');
  expect(requests).toEqual([
    `${ALL} Bearer alice`,
    '/api/auth/session Bearer bob',
  ]);
});

test('an earlier sign-out cannot resume response capture during a later one', async () => {
  const { port, bearerStore, reply, clock } = await signedInDevice();
  reply.resolve(Response.json({ ok: true }));
  await port.signOut();
  clock.advance(250);
  await bearerStore.write('bob');
  await port.signOut();
  const response = new Response(null, {
    headers: { 'set-auth-token': 'next' },
  });
  clock.advance(250);
  bearerStore.captureFromResponse(response);
  expect(await port.getFreshToken()).toBeNull();
  clock.advance(250);
  bearerStore.captureFromResponse(response);
  expect(await port.getFreshToken()).toBe('next');
});

test('signing out everywhere clears the original session once confirmed', async () => {
  const { port, bearerStore, requests, reply, started } =
    await signedInDevice();
  const done = port.signOutEverywhere();
  await started.promise;
  expect(await port.getFreshToken()).toBe('alice');
  reply.resolve(Response.json({ ok: true }));
  await done;
  expect(await port.getFreshToken()).toBeNull();
  expect(port.session.getSnapshot().session).toBeNull();
  expect(await bearerStore.pendingRevocations()).toEqual([]);
  expect(requests).toEqual([`${ALL} Bearer alice`]);
});

test('a refused sign-out everywhere leaves the original session in place', async () => {
  const { port, bearerStore, requests, reply } = await signedInDevice();
  const initial = port.session.getSnapshot();
  reply.resolve(Response.json({}, { status: 503 }));
  await expect(port.signOutEverywhere()).rejects.toThrow('503');
  expect(await port.getFreshToken()).toBe('alice');
  expect(port.session.getSnapshot()).toBe(initial);
  expect(await bearerStore.pendingRevocations()).toEqual([]);
  expect(requests).toEqual([`${ALL} Bearer alice`]);
});
