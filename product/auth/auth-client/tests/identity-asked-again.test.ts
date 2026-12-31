import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
  createAuthBridgeRefs,
} from '@product/auth-client/auth-bridge-refresh';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';

const NEW_GUEST = '22222222-2222-4222-8222-222222222222';
const KNOWN_GUEST = '33333333-3333-4333-8333-333333333333';
const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const HALF_A_MINUTE_MS = 30_000;
const MINUTE_MS = 60_000;
const MOST_TURNS = 10_000;

type Asked = { readonly at: number; readonly about: 'guest' | 'session' };
type Answer = (asked: Asked, token: string | null) => Response;

const down: Answer = () => new Response('Temporarily down', { status: 503 });

const works: Answer = ({ about }) =>
  about === 'guest'
    ? Response.json({ userId: NEW_GUEST, accountId: NEW_GUEST, isAnon: true })
    : Response.json({ accountId: ACCOUNT });

function tokenIn(init: RequestInit | undefined): string | null {
  const header = new Headers(init?.headers).get('Authorization');
  return header?.replace('Bearer ', '') ?? null;
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
}

type HarnessClock = ReturnType<typeof createHarnessClock>['clock'];

async function pass(clock: HarnessClock, ms: number): Promise<void> {
  const end = clock.now() + ms;
  for (let turn = 0; turn < MOST_TURNS; turn += 1) {
    const due = clock.nextDueAt();
    if (due === null || due > end) break;
    clock.set(due);
    await settle();
  }
  clock.set(end);
  await settle();
}

function bridge(first: Answer) {
  const { clock, timers } = createHarnessClock();
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const asked: Asked[] = [];
  const errors: string[] = [];
  const server = { answer: first };
  const deps: AuthBridgeRefreshDeps = {
    apiUrl: 'https://api.test',
    deviceId: 'device-1',
    fetchFn: async (input, init) => {
      const about = String(input).endsWith('/identity/anon/ensure')
        ? 'guest'
        : 'session';
      const question: Asked = { at: clock.now(), about };
      asked.push(question);
      return server.answer(question, tokenIn(init));
    },
    store,
    log: {
      info: () => undefined,
      warn: () => undefined,
      error: (message) => {
        errors.push(message);
      },
    },
    timers,
    createId: () => NEW_GUEST,
    ...createAuthBridgeRefs(timers),
  };
  return {
    clock,
    deps,
    server,
    asked,
    errors,
    pass: (ms: number) => pass(clock, ms),
    refresh: new AuthBridgeRefresh(deps),
    accountId: () => store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY),
    token: () => new SessionCapabilityStore(store).readToken(),
    signedIn: async (token: string): Promise<void> => {
      await new SessionCapabilityStore(store).write({
        token,
        expiresAt: null,
        externalUserId: null,
      });
      await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, ACCOUNT);
    },
  };
}

function session(token: string, force = false) {
  return { token, expiresAt: null, externalUserId: null, force };
}

// regression: a-guest-was-never-asked-for-again
describe('a guest the server could not be asked about', () => {
  test('is asked for again until the server answers', async () => {
    const app = bridge(down);
    await app.refresh.bindLocalAccountThenEnsure();
    expect(app.asked).toEqual([{ at: 0, about: 'guest' }]);

    await app.pass(3_000);
    expect(app.asked.map(({ at }) => at)).toEqual([0, 1_000, 3_000]);

    app.server.answer = works;
    await app.pass(4_000);
    expect(app.asked.map(({ at }) => at)).toEqual([0, 1_000, 3_000, 7_000]);
    expect(app.accountId()).toBe(NEW_GUEST);
    expect(app.errors).toEqual([]);
    expect(app.clock.nextDueAt()).toBeNull();
  });

  test('is asked for twice a minute at most while the trouble lasts', async () => {
    const app = bridge(down);
    await app.refresh.bindLocalAccountThenEnsure();
    await app.pass(10 * MINUTE_MS);
    const before = app.asked.length;
    await app.pass(10 * MINUTE_MS);
    expect(app.asked.length - before).toBe((10 * MINUTE_MS) / HALF_A_MINUTE_MS);
  });

  test('takes over the guest the server knows, even when the first question was lost', async () => {
    const app = bridge(down);
    await app.refresh.bindLocalAccountThenEnsure();
    await app.refresh.handleSignedOut();
    app.server.answer = () => Response.json({ userId: KNOWN_GUEST });
    await app.pass(MINUTE_MS);
    expect(app.accountId()).toBe(KNOWN_GUEST);
  });

  test('is not asked for again after a refusal', async () => {
    const app = bridge(() =>
      Response.json({ error: 'Not a device' }, { status: 400 })
    );
    await app.refresh.bindLocalAccountThenEnsure();
    await app.pass(MINUTE_MS);
    expect(app.asked).toHaveLength(1);
    expect(app.errors).toEqual(['auth/anon/ensure failed']);
  });

  test('is not asked for any more once somebody signs in', async () => {
    const app = bridge(down);
    await app.refresh.bindLocalAccountThenEnsure();
    app.server.answer = works;
    await app.refresh.runRefresh(session('new-sign-in'));
    await app.pass(MINUTE_MS);
    expect(app.asked.map(({ about }) => about)).toEqual(['guest', 'session']);
    expect(app.accountId()).toBe(ACCOUNT);
  });

  test('is not asked for any more once the app is closed', async () => {
    const app = bridge(down);
    await app.refresh.bindLocalAccountThenEnsure();
    app.deps.askAgain.stop();
    await app.pass(MINUTE_MS);
    expect(app.asked).toHaveLength(1);
  });
});

// regression: a-session-was-never-checked-again
describe('a session the server could not be asked about', () => {
  test('stays, and is asked about again until the server answers', async () => {
    const app = bridge(down);
    await app.signedIn('session');
    await app.refresh.runRefresh(session('session', true));
    expect(app.token()).toBe('session');
    app.server.answer = works;
    await app.pass(MINUTE_MS);
    expect(app.asked).toEqual([
      { at: 0, about: 'session' },
      { at: 1_000, about: 'session' },
    ]);
    expect(app.token()).toBe('session');
    expect(app.deps.lastSyncedTokenRef.current).toBe('session');
    expect(app.errors).toEqual([]);
  });

  test('becomes the session once the server answers, when it is new', async () => {
    const app = bridge(down);
    await app.refresh.runRefresh(session('new-sign-in'));
    expect(app.token()).toBeNull();
    app.server.answer = works;
    await app.pass(MINUTE_MS);
    expect(app.token()).toBe('new-sign-in');
    expect(app.accountId()).toBe(ACCOUNT);
  });

  test('is forgotten when its person signs out, and the guest is asked for instead', async () => {
    const app = bridge(down);
    await app.signedIn('session');
    await app.refresh.runRefresh(session('session', true));
    await app.refresh.handleSignedOut({ rotateAccount: true });
    app.server.answer = works;
    await app.pass(MINUTE_MS);
    expect(app.asked.map(({ about }) => about)).toEqual([
      'session',
      'guest',
      'guest',
    ]);
    expect(app.token()).toBeNull();
    expect(app.accountId()).toBe(NEW_GUEST);
  });

  // regression: a-blocked-identity-request-was-repeated-without-a-pause
  test('is asked about with pauses when only this request finds no way', async () => {
    const app = bridge(() => {
      throw new HttpNetworkError('blocked');
    });
    app.deps.waitUntilAvailable = () => Promise.resolve();
    await app.signedIn('session');
    await app.refresh.runRefresh(session('session', true));
    await app.pass(10 * MINUTE_MS);
    expect(app.asked.length).toBeLessThan(60);
    expect(app.token()).toBe('session');
  });
});

// regression: an-older-session-ended-the-newer-sign-in
test('an older session that ended leaves the newer sign-in alone', async () => {
  const app = bridge((_asked, token) =>
    token === 'older'
      ? Response.json({ error: 'Invalid or expired session' }, { status: 401 })
      : works(_asked, token)
  );
  const older = app.refresh.runRefresh(session('older'));
  await app.refresh.runRefresh(session('newer'));
  await older;
  await app.pass(MINUTE_MS);
  expect(app.asked.map(({ about }) => about)).toEqual(['session', 'session']);
  expect(app.token()).toBe('newer');
  expect(app.accountId()).toBe(ACCOUNT);
});
