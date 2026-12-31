import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import {
  insertLocalSoloSpace,
  stopLocalSoloSpace,
} from '@product/spaces-client/local-solo-space-actions';
import { createLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { createSpaceAdmissionsInFlight } from '@product/spaces-client/space-admissions-in-flight';
import { createSignal, flush } from 'solid-js';
import {
  countedGated,
  fakeMutationClient,
  spyTransport,
  withRoot,
} from './solo-space-doubles';
import { syncEngineDouble } from './sync-engine-double';

test('persists registered spaces and titles in kv across reloads and isolates accounts', async () => {
  const kv = new KvImplInMemory();
  await withRoot(async () => {
    const [accountId, setAccountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    await store.register('space-a', 'acct-1');
    await store.setTitle('space-a', 'Solo Practice');
    expect(store.isLocal('space-a')).toBe(true);
    setAccountId('acct-2');
    flush();
    expect(store.isLocal('space-a')).toBe(false);
  });

  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const reloaded = createLocalSoloSpaces(kv, accountId);
    await reloaded.whenReady();
    expect(reloaded.ready()).toBe(true);
    expect(reloaded.isLocal('space-a')).toBe(true);
    expect(reloaded.isLocal('server-space')).toBe(false);
  });
});

test('gates room transport until promote succeeds and replays queued rename', async () => {
  const kv = new KvImplInMemory();
  const { client, calls } = fakeMutationClient();
  const admissions = createSpaceAdmissionsInFlight();
  const inner = spyTransport();
  const received: unknown[] = [];

  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    await store.register('space-solo', 'acct-1');
    await store.setTitle('space-solo', 'My Solo Room');

    const { gated, opens } = countedGated(store, 'space-solo', inner);
    gated.subscribe((raw) => received.push(raw));
    const connecting = gated.connect();
    gated.sendJson({ hello: true });
    gated.sendWaiting?.();
    gated.probeLiveness?.();
    gated.reconnect?.();
    expect(opens()).toBe(0);
    expect(inner.connects()).toBe(0);
    expect(inner.sends()).toBe(0);
    expect(inner.flushes()).toBe(0);
    expect(inner.probes()).toBe(0);

    const promotedEvents: string[] = [];
    await Promise.all([
      store.promote('space-solo', {
        mutationClient: client,
        admissions,
        onPromoting: () => promotedEvents.push('promoting'),
      }),
      store.promote('space-solo', {
        mutationClient: client,
        admissions,
        onPromoting: () => promotedEvents.push('promoting-dup'),
      }),
    ]);
    await connecting;
    expect(promotedEvents).toEqual(['promoting']);

    expect(calls).toEqual([
      { name: 'startSpace', args: { spaceId: 'space-solo' } },
      {
        name: 'renameSpace',
        args: { spaceId: 'space-solo', title: 'My Solo Room' },
      },
    ]);
    expect(admissions.startedHere('space-solo')).toBe(true);
    expect(admissions.get('space-solo')).toBe('mut-1');
    expect(store.isLocal('space-solo')).toBe(false);
    expect(opens()).toBe(1);
    expect(inner.connects()).toBe(1);
    gated.sendWaiting?.();
    expect(inner.flushes()).toBe(1);
    inner.emit('welcome');
    expect(received).toEqual(['welcome']);
    gated.destroy();
    expect(inner.destroys()).toBe(1);
  });
});

test('never opens transport when a local solo space is stopped', async () => {
  const kv = new KvImplInMemory();
  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    await store.register('space-stop', 'acct-1');
    const { gated, opens } = countedGated(store, 'space-stop', spyTransport());
    const connecting = gated.connect();
    await store.markStopped('space-stop');
    await connecting;
    expect(opens()).toBe(0);
    expect(store.isActiveLocal('space-stop')).toBe(false);
  });
});

test('opens immediately for existing server-saved spaces', async () => {
  const kv = new KvImplInMemory();
  const inner = spyTransport();
  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    const { gated, opens } = countedGated(
      store,
      'existing-server-space',
      inner
    );
    await gated.connect();
    expect(opens()).toBe(1);
    expect(inner.connects()).toBe(1);
  });
});

// regression: solo-host-commands-held-back
test('lets what waits go out as soon as somebody asks for it', async () => {
  const kv = new KvImplInMemory();
  const inner = spyTransport();
  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    const { gated } = countedGated(store, 'existing-server-space', inner);
    gated.sendWaiting?.();
    expect(inner.releases()).toBe(0);
    await gated.connect();
    gated.sendWaiting?.();
    expect(inner.releases()).toBe(1);
  });
});

test('keeps space local and notifies hosting limit when promote fails', async () => {
  const kv = new KvImplInMemory();
  const decision = {
    allowed: false,
    policyVersion: 'v1',
    reason: 'limit',
  };
  const { client } = fakeMutationClient({
    failWith: { message: 'Hosting limit reached', meta: { decision } },
  });
  const offered: unknown[] = [];

  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    await store.register('space-limited', 'acct-1');
    await expect(
      store.promote('space-limited', {
        mutationClient: client,
        admissions: null,
        onLimited: (d) => offered.push(d),
      })
    ).rejects.toThrow('Hosting limit reached');
    expect(store.isLocal('space-limited')).toBe(true);
    expect(offered).toEqual([decision]);
  });
});

test('markStopped keeps isLocal true, disables isActiveLocal, blocks promote, and persists', async () => {
  const kv = new KvImplInMemory();
  const { client, calls } = fakeMutationClient();
  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    await store.register('space-mark-stop', 'acct-1');
    expect(store.isActiveLocal('space-mark-stop')).toBe(true);
    const { gated, opens } = countedGated(
      store,
      'space-mark-stop',
      spyTransport()
    );
    const connecting = gated.connect();
    await store.markStopped('space-mark-stop');
    await connecting;
    expect(store.isLocal('space-mark-stop')).toBe(true);
    expect(store.isActiveLocal('space-mark-stop')).toBe(false);
    expect(await store.waitUntilPromoted('space-mark-stop')).toBe('removed');
    const stoppedEvents: string[] = [];
    await store.promote('space-mark-stop', {
      mutationClient: client,
      admissions: null,
      onPromoting: () => stoppedEvents.push('unexpected'),
    });
    expect(stoppedEvents).toEqual([]);
    expect(calls).toEqual([]);
    expect(opens()).toBe(0);
    expect(gated.isConnected).toBe(false);
    await store.markStopped('missing-space');
    await store.setTitle('missing-space', 'Ignored');
  });

  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const reloaded = createLocalSoloSpaces(kv, accountId);
    await reloaded.whenReady();
    expect(reloaded.isLocal('space-mark-stop')).toBe(true);
    expect(reloaded.isActiveLocal('space-mark-stop')).toBe(false);
    expect(await reloaded.waitUntilPromoted('space-mark-stop')).toBe('removed');
  });
});

test('handles null kv, handler forwarding, post-connect calls, and destroy before connect', async () => {
  await withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(null, accountId);
    expect(store.ready()).toBe(true);
    expect(store.isLocal('any')).toBe(false);
    expect(store.isActiveLocal('any')).toBe(false);
    await store.register('space-mem', 'acct-1');
    expect(store.isActiveLocal('space-mem')).toBe(true);

    const inner = spyTransport();
    const { gated } = countedGated(store, 'server-space', inner);
    const handlers = {
      onOpen: () => undefined,
      onClose: () => undefined,
      onError: () => undefined,
    };
    gated.subscribe(() => undefined)();
    gated.onHandlers(handlers)();
    gated.onHandlers(handlers);
    await gated.connect();
    expect(gated.isConnected).toBe(true);
    await gated.connect();
    gated.probeLiveness?.();
    gated.reconnect?.();
    expect(inner.connects()).toBe(2);
    expect(inner.probes()).toBe(1);
    expect(inner.reconnects()).toBe(1);

    const { gated: dead } = countedGated(
      store,
      'server-space-2',
      spyTransport()
    );
    dead.destroy();
    await dead.connect();
    expect(dead.isConnected).toBe(false);
  });
});

const TEST_KV_ATTR = asKeyword('test/value');

type RecordedStatement = {
  readonly sql: string;
  readonly values: readonly unknown[];
};

function recordingDb(): {
  readonly db: SyncEngine['db'];
  readonly statements: RecordedStatement[];
} {
  const statements: RecordedStatement[] = [];
  const base = syncEngineDouble().db;
  const db: SyncEngine['db'] = {
    ...base,
    run: async (query) => {
      statements.push({ sql: query.sql, values: query.values });
      return { changes: 1, lastInsertRowid: 0 };
    },
    transaction: async (fn) => fn(db),
  };
  return { db, statements };
}

test('local solo space actions update sql and clear room kv', async () => {
  const { db, statements } = recordingDb();
  await insertLocalSoloSpace({
    db,
    spaceId: 'space-sql',
    accountId: 'acct-1',
    deviceId: 'dev-1',
    now: '2026-12-31T00:00:00.000Z',
  });
  expect(statements.map((s) => s.sql.trim().split(/\s+/)[2])).toEqual([
    'spaces',
    'spaces_users',
    'spaces_open_sessions',
  ]);

  const kv = new KvImplInMemory();
  const scoped = keyValueRoomClientKeywords('space-sql', 'dev-1');
  const legacy = keyValueRoomClientKeywords('space-sql');
  await kv.put(scoped.committed, { [TEST_KV_ATTR]: true });
  await kv.put(scoped.queue, { [TEST_KV_ATTR]: true });
  await kv.put(legacy.queue, { [TEST_KV_ATTR]: true });

  statements.length = 0;
  await stopLocalSoloSpace({
    db,
    kv,
    spaceId: 'space-sql',
    localDevice: 'dev-1',
    viewingId: 'dev-1',
    now: '2026-12-31T00:05:00.000Z',
  });
  expect(statements.map((s) => s.sql.trim().split(/\s+/)[1])).toEqual([
    'spaces',
    'spaces_open_sessions',
  ]);
  expect(await kv.get(scoped.committed)).toBeNull();
  expect(await kv.get(scoped.queue)).toBeNull();
  expect(await kv.get(legacy.queue)).toBeNull();

  statements.length = 0;
  await stopLocalSoloSpace({
    db,
    kv: null,
    spaceId: 'space-sql',
    localDevice: '',
    viewingId: undefined,
    now: '2026-12-31T00:06:00.000Z',
  });
  expect(statements).toHaveLength(1);
});
