import { expect, test } from 'bun:test';
import { createMessageNamespace } from '@pkgs/message-shared-ts/message';
import type { RoomConnection } from '@pkgs/room-root-shared-ts/room-server-types';
import type { RoomStorage } from '@pkgs/room-root-shared-ts/server-core-storage';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';
import { welcomeDependentConnections } from '../src/room-server-welcome';

const joinedEvent = createMessageNamespace('test')(
  'joined',
  (value): value is { readonly target: string } =>
    typeof value === 'object' && value !== null && 'target' in value
);

function makeConnection(
  id: string,
  mode: 'authority' | 'dependent' | 'dependent-read' | 'full'
): { conn: RoomConnection; sent: unknown[] } {
  const sent: unknown[] = [];
  const conn: RoomConnection = {
    id,
    actor: { id: `actor-${id}`, clientId: `client-${id}` },
    grants: [],
    view:
      mode === 'dependent' || mode === 'dependent-read'
        ? { mode, reason: 'waiting' }
        : { mode },
    send: (frame) => {
      sent.push(frame);
    },
  };
  return { conn, sent };
}

function makeCountingStorage(entries: readonly LogEntry[]) {
  let loadCalls = 0;
  const storage: RoomStorage = {
    loadLiveState: () => Promise.resolve(null),
    replaceLiveState: () => Promise.resolve(false),
    eraseIdentity: () => Promise.resolve(),
    loadEventsAfter: () =>
      new Promise((resolve) => {
        loadCalls += 1;
        resolve([...entries]);
      }),
    getLastSeq: () =>
      new Promise((resolve) => {
        resolve(entries.length);
      }),
    commitCommand: () => Promise.resolve(),
    getDedupOutcome: () => Promise.resolve(null),
    putDedupOutcome: () => Promise.resolve(),
  };
  return { storage, getLoadCalls: () => loadCalls };
}

test('welcomeDependentConnections loads events once and fans out to all waiting dependent connections', async () => {
  const auth = makeConnection('auth', 'authority');
  const dep1 = makeConnection('dep-1', 'dependent');
  const dep2 = makeConnection('dep-2', 'dependent-read');
  const dep3 = makeConnection('dep-3', 'dependent');
  const connections = new Map<string, RoomConnection>([
    [auth.conn.id, auth.conn],
    [dep1.conn.id, dep1.conn],
    [dep2.conn.id, dep2.conn],
    [dep3.conn.id, dep3.conn],
  ]);
  const storedEntries: LogEntry[] = [
    {
      seq: 1,
      ts: 100,
      actor: auth.conn.actor,
      event: joinedEvent({ target: 'dep-1' }),
    },
    {
      seq: 2,
      ts: 200,
      actor: auth.conn.actor,
      event: joinedEvent({ target: 'dep-2' }),
    },
  ];
  const { storage, getLoadCalls } = makeCountingStorage(storedEntries);
  let tipCalls = 0;

  await welcomeDependentConnections({
    connections,
    storage,
    topic: 'room:test',
    getRoster: () => [auth.conn.actor, dep1.conn.actor],
    tip: () =>
      new Promise((resolve) => {
        tipCalls += 1;
        resolve(2);
      }),
    view: (conn) => (entries) =>
      entries.filter(
        (entry) =>
          joinedEvent.is(entry.event) && entry.event.payload.target === conn.id
      ),
  });

  expect(getLoadCalls()).toBe(1);
  expect(tipCalls).toBe(1);
  expect(auth.sent).toEqual([]);
  expect(dep1.sent[0]).toMatchObject({
    kind: 'welcome',
    entries: [storedEntries[0]],
  });
  expect(dep2.sent[0]).toMatchObject({
    kind: 'welcome',
    entries: [storedEntries[1]],
  });
  expect(dep3.sent[0]).toMatchObject({ kind: 'welcome', entries: [] });
});
