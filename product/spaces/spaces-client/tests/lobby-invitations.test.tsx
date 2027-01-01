import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { createSqlWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { useLobbyInvitations } from '@product/spaces-client/use-lobby-invitations';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

function invitationReads(watch?: SyncEngine['watch']) {
  const calls: string[] = [];
  const released: string[] = [];
  const [pending, setPending] = createSignal(false);
  const engine = syncEngineDouble({
    watch:
      watch ??
      watchRows(() => ({
        rows: () => (pending() ? [{ missing: 1 }] : []),
        hydrated: () => true,
        subscribe: () => () => undefined,
      })),
    subscribeQuery(name, params, options) {
      expect(params).toEqual({});
      expect(options?.asksAgain).toBe(true);
      calls.push(name);
      return {
        ...settledQuerySubscription(),
        unsubscribe: () => {
          released.push(name);
        },
      };
    },
  });
  return { engine, calls, released, setPending };
}

function mountInvitations(watch?: SyncEngine['watch']) {
  const [account, setAccount] = createSignal<string | null>('member');
  const time = createHarnessClock();
  const lifecycle = createControllableLifecycle();
  const reads = invitationReads(watch);
  const [visible, setVisible] = createSignal(true);
  let listening = () => false;
  function Lobby() {
    listening = useLobbyInvitations(visible, account);
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <AppLifecycleProvider value={lifecycle.lifecycle}>
        <SyncEngineProvider value={reads.engine}>
          <Lobby />
        </SyncEngineProvider>
      </AppLifecycleProvider>
    </ClockProvider>
  ));
  const pass = (ms: number) => {
    flush();
    time.clock.advance(ms);
    flush();
  };
  return {
    ...reads,
    ...lifecycle,
    setAccount,
    setVisible,
    listening: () => listening(),
    pass,
    leave: view.unmount,
  };
}

const ENDED = '2026-12-28T08:00:00.000Z';

async function lobbyRequestsWith(seats: Sql<unknown>) {
  const db = await openConformanceDb([...FRIENDS_TABLES, ...SPACES_TABLES]);
  try {
    await db.run(sql`INSERT INTO friends_friendships (id, user_low, user_high, deleted_at)
      VALUES ('one', 'alice', 'member', NULL), ('two', 'member', 'zoe', NULL),
        ('old', 'former', 'member', ${ENDED})`);
    await db.run(sql`INSERT INTO spaces (id, stopped_at, deleted_at)
      VALUES ('known', NULL, NULL), ('stopped', ${ENDED}, NULL), ('deleted', NULL, ${ENDED})`);
    await db.run(seats);
    const read = Promise.withResolvers<void>();
    const { watch } = createSqlWatchRegistry({
      db,
      bus: createTableChangeBus(),
      timers: createHarnessClock().timers,
      scheduleNotify(notify) {
        notify();
        read.resolve();
      },
    });
    const { calls, released, pass, leave } = mountInvitations(watch);
    pass(0);
    await read.promise;
    pass(60_000);
    leave();
    expect(released).toEqual(calls);
    return calls;
  } finally {
    await db.disconnect();
  }
}

test.each(['alice', 'zoe'])(
  'the lobby requests missing details once for joined friend %s',
  async (friend) => {
    const calls = await lobbyRequestsWith(sql`
      INSERT INTO spaces_users (id, space_id, user_id, joined)
      VALUES ('a', 'first', ${friend}, TRUE), ('b', 'second', ${friend}, TRUE)`);
    expect(calls).toEqual(['mySpaces', 'mySpaceUsers']);
  }
);

test('known spaces and seats that do not grant lobby access need no details', async () => {
  const calls = await lobbyRequestsWith(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined, deleted_at)
    VALUES ('a', 'known', 'alice', TRUE, NULL),
      ('b', 'stopped', 'zoe', TRUE, NULL),
      ('c', 'deleted', 'alice', TRUE, NULL),
      ('d', 'departed', 'zoe', TRUE, ${ENDED}),
      ('e', 'invited-friend', 'alice', FALSE, NULL),
      ('f', 'old-friend', 'former', TRUE, NULL),
      ('g', 'unrelated', 'stranger', TRUE, NULL)`);
  expect(calls).toEqual(['mySpaceUsers']);
});

function chooseSpaces(lobby: ReturnType<typeof mountInvitations>) {
  lobby.setVisible(false);
  lobby.pass(0);
  lobby.setVisible(true);
  lobby.pass(300);
}

test('opening the default home and resuming it need no live invitation subscription', () => {
  const lobby = mountInvitations();
  lobby.pass(1_000);
  expect(lobby.listening()).toBe(false);
  lobby.setForeground(false);
  lobby.pass(0);
  lobby.setForeground(true);
  lobby.pass(1_000);
  expect(lobby.listening()).toBe(false);
  expect(lobby.calls).toEqual(['mySpaceUsers', 'mySpaceUsers']);
});

test('the first membership check can deliver a pending invitation without a live connection', () => {
  const lobby = mountInvitations();
  chooseSpaces(lobby);
  expect(lobby.calls).toEqual(['mySpaceUsers']);
  expect(lobby.listening()).toBe(false);
  lobby.setPending(true);
  lobby.pass(0);
  lobby.setPending(false);
  lobby.pass(1_000);
  expect(lobby.listening()).toBe(false);
  expect(lobby.calls).toEqual(['mySpaceUsers', 'mySpaces']);
  expect(lobby.released).toEqual(lobby.calls);
});

test('an invitation arriving after the first check reaches the open lobby without polling', () => {
  const lobby = mountInvitations();
  chooseSpaces(lobby);
  const { calls, listening, pass, setPending } = lobby;
  expect(listening()).toBe(false);
  pass(300);
  pass(5_000);
  expect(calls).toEqual(['mySpaceUsers']);
  expect(listening()).toBe(true);
  setPending(true);
  pass(0);
  expect(calls).toEqual(['mySpaceUsers', 'mySpaces']);
  setPending(false);
  pass(9_999);
  expect(listening()).toBe(true);
  pass(1);
  expect(listening()).toBe(false);
  pass(60 * 60_000);
  expect(calls).toEqual(['mySpaceUsers', 'mySpaces']);
});

test('only the current visible, online account listens for incoming invitations', () => {
  const lobby = mountInvitations();
  for (const change of [
    lobby.setVisible,
    lobby.setForeground,
    lobby.setOnline,
  ]) {
    chooseSpaces(lobby);
    lobby.pass(1_000);
    expect(lobby.listening()).toBe(true);
    change(false);
    lobby.pass(0);
    expect(lobby.listening()).toBe(false);
    change(true);
    lobby.pass(0);
  }
  chooseSpaces(lobby);
  lobby.pass(1_000);
  expect(lobby.listening()).toBe(true);
  lobby.setAccount('someone-else');
  lobby.pass(0);
  expect(lobby.listening()).toBe(false);
  lobby.pass(1_000);
  expect(lobby.listening()).toBe(false);
  lobby.setAccount(null);
  lobby.pass(60_000);
  expect(lobby.listening()).toBe(false);
});

test('a lobby visit checks membership once and only requests missing invitation details', () => {
  const { calls, released, pass, setPending } = mountInvitations();
  pass(1_000);
  expect(calls).toEqual(['mySpaceUsers']);
  pass(60 * 60_000);
  expect(calls).toEqual(['mySpaceUsers']);
  setPending(true);
  pass(0);
  expect(calls).toEqual(['mySpaceUsers', 'mySpaces']);
  setPending(false);
  pass(60_000);
  expect(calls).toEqual(['mySpaceUsers', 'mySpaces']);
  expect(released).toEqual(calls);
});

test('leaving immediately, hiding or going offline cancels the lobby check', () => {
  const { calls, pass, setVisible, setForeground, setOnline, leave } =
    mountInvitations();
  pass(0);
  setVisible(false);
  pass(1_000);
  setVisible(true);
  pass(0);
  setForeground(false);
  pass(1_000);
  setOnline(false);
  setForeground(true);
  pass(1_000);
  expect(calls).toEqual([]);
  setOnline(true);
  pass(1_000);
  expect(calls).toEqual(['mySpaceUsers']);
  setVisible(false);
  pass(0);
  setVisible(true);
  pass(0);
  leave();
  pass(1_000);
  expect(calls).toEqual(['mySpaceUsers']);
});

test('a signed-out lobby never refreshes account memberships or invitation details', () => {
  const { calls, pass, setAccount, setPending } = mountInvitations();
  pass(0);
  setAccount(null);
  setPending(true);
  pass(1_000);
  expect(calls).toEqual([]);
});

test('a membership received while the lobby is hidden waits for the next visit', () => {
  const { calls, pass, setVisible, setPending } = mountInvitations();
  setVisible(false);
  pass(0);
  setPending(true);
  pass(1_000);
  expect(calls).toEqual([]);
  setVisible(true);
  pass(0);
  expect(calls).toEqual(['mySpaces']);
  setPending(false);
  pass(1_000);
  expect(calls).toEqual(['mySpaces', 'mySpaceUsers']);
});
