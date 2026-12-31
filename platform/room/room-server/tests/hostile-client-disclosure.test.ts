import { expect, test } from 'bun:test';
import { createMessageNamespace } from '@platform/message-shared/message';
import { entriesFor } from '@platform/room-shared/private-events';
import type {
  RoomConnection,
  RoomTamperRefusal,
} from '@platform/room-shared/room-server-types';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  sendCommitted,
  sendConnectionWelcome,
  sendDedupReplay,
} from '../src/room-server-fanout';
import { welcomeDependentConnections } from '../src/room-server-welcome';

const ns = createMessageNamespace('hostile-disc');
const Secret = ns('secret', (v): v is { readonly card: string } => {
  return typeof v === 'object' && v !== null && 'card' in v;
});

function failingStorage(): RoomStorage {
  const entries: LogEntry[] = [];
  const dedup = new Map<string, CommandDedupOutcome>();
  return {
    loadLiveState: async () => null,
    replaceLiveState: async () => false,
    eraseIdentity: async () => {},
    loadEventsAfter: async () => {
      throw new Error('SECRET_DB_DSN=postgres://admin:pw@internal');
    },
    getLastSeq: async () => entries.length,
    commitCommand: async () => {},
    getDedupOutcome: async (_t, id) => dedup.get(id) ?? null,
    putDedupOutcome: async () => {},
  };
}

function makeConnection(
  id: string,
  actorId: string,
  options: Partial<RoomConnection> = {}
) {
  const sent: unknown[] = [];
  const conn: RoomConnection = {
    id,
    actor: { id: actorId, clientId: `client-${id}` },
    grants: [],
    view: { mode: 'full' },
    send: (frame) => {
      sent.push(frame);
    },
    ...options,
  };
  return { conn, sent };
}

test('RT-13: welcome failures sanitize internal error text', async () => {
  const boomStorage = failingStorage();
  const dep = makeConnection('dep', 'alice', {
    view: { mode: 'dependent', reason: 'waiting' },
  });
  const auth = makeConnection('auth', 'host', {
    view: { mode: 'authority' },
  });
  await welcomeDependentConnections({
    connections: new Map([
      [dep.conn.id, dep.conn],
      [auth.conn.id, auth.conn],
    ]),
    storage: boomStorage,
    topic: 'chess-match:err',
    getRoster: () => [],
    tip: async () => 1,
    view: () => (e) => e,
    onTamper: () => {},
  });
  expect(JSON.stringify(dep.sent)).not.toContain('SECRET_DB_DSN');
  expect(dep.sent[0]).toMatchObject({
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.internal, reason: 'welcome_unavailable' },
  });

  const direct = makeConnection('dir', 'bob');
  await sendConnectionWelcome({
    connection: direct.conn,
    storage: boomStorage,
    topic: 'chess-match:err',
    fromSeq: 0,
    roster: [],
    available: () => true,
    tip: async () => 1,
    view: (e) => e,
    onTamper: () => {},
  });
  expect(JSON.stringify(direct.sent)).not.toContain('SECRET_DB_DSN');
  expect(direct.sent[0]).toMatchObject({
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.internal, reason: 'welcome_unavailable' },
  });
});

test('RT-13: sendDedupReplay blocks cross-actor probing of rejected errors', () => {
  const tampers: RoomTamperRefusal[] = [];
  const ownerSent: unknown[] = [];
  const probeSent: unknown[] = [];
  const prior = {
    kind: 'rejected' as const,
    actorId: 'alice',
    error: {
      type: ROOM_ERROR_TYPE.conflict,
      reason: 'sensitive-internal-detail',
    },
  };
  sendDedupReplay((f) => ownerSent.push(f), 'cmd-1', prior, {
    view: (e) => e,
    actorId: 'alice',
    onTamper: (e) => tampers.push(e),
  });
  sendDedupReplay((f) => probeSent.push(f), 'cmd-1', prior, {
    view: (e) => e,
    actorId: 'mallory',
    onTamper: (e) => tampers.push(e),
  });
  expect(ownerSent[0]).toMatchObject({
    error: { reason: 'sensitive-internal-detail' },
  });
  expect(JSON.stringify(probeSent)).not.toContain('sensitive-internal-detail');
  expect(tampers[0]?.code).toBe('dedup_cross_actor_probe');
});

test('RT-13: sendCommitted hides unsaved from non-keepers and commandId on withheld entries', () => {
  const keeper = makeConnection('k1', 'alice', { keepsEntries: () => true });
  const spectator = makeConnection('s1', 'eve', { keepsEntries: () => false });
  sendCommitted({
    connections: new Map([
      [keeper.conn.id, keeper.conn],
      [spectator.conn.id, spectator.conn],
    ]),
    module: { audience: (event) => (Secret.is(event) ? ['alice'] : null) },
    commits: [
      {
        commandId: 'secret-cmd-1',
        entries: [{ seq: 1, event: Secret({ card: 'AS' }), ts: 100 }],
      },
      {
        commandId: 'secret-cmd-2',
        entries: [{ seq: 2, event: Secret({ card: 'KH' }), ts: 101 }],
      },
    ],
    reads: () => true,
    waiting: {
      unsaved: { after: 0, ids: ['secret-cmd-1'], seal: 'deadbeef' },
    },
  });
  const keeperJson = JSON.stringify(keeper.sent[0]);
  const specJson = JSON.stringify(spectator.sent[0]);
  expect(keeperJson).toContain('"unsaved"');
  expect(keeperJson).toContain('"commands"');
  expect(specJson).not.toContain('"unsaved"');
  expect(specJson).not.toContain('"commands"');
  expect(specJson).not.toContain('"commandId"');
  expect(specJson).not.toContain('secret-cmd');
  expect(specJson).not.toContain('AS');
});

const SeatCard = ns(
  'seat-card',
  (v): v is { readonly to: string; readonly card: string } =>
    typeof v === 'object' && v !== null && 'to' in v && 'card' in v
);

test('RT-13: multi-seat commits keep commandId for visible or authored entries', () => {
  const alice = makeConnection('a1', 'alice');
  const bob = makeConnection('b1', 'bob');
  const eve = makeConnection('e1', 'eve');
  const conns = new Map([
    [alice.conn.id, alice.conn],
    [bob.conn.id, bob.conn],
    [eve.conn.id, eve.conn],
  ]);
  const module = { audience: (e: unknown) => (SeatCard.is(e) ? [e.to] : null) };
  sendCommitted({
    connections: conns,
    module,
    commits: [
      {
        commandId: 'deal-1',
        actorId: 'alice',
        entries: [
          { seq: 1, event: SeatCard({ to: 'alice', card: 'AS' }), ts: 10 },
          { seq: 2, event: SeatCard({ to: 'bob', card: 'KD' }), ts: 10 },
        ],
      },
    ],
    reads: () => true,
    waiting: {},
  });
  expect(JSON.stringify(alice.sent[0])).toContain('"commandId":"deal-1"');
  expect(JSON.stringify(alice.sent[0])).not.toContain('KD');
  expect(JSON.stringify(bob.sent[0])).toContain('"commandId":"deal-1"');
  expect(JSON.stringify(bob.sent[0])).not.toContain('AS');
  expect(JSON.stringify(eve.sent[0])).not.toContain('deal-1');
  sendCommitted({
    connections: conns,
    module,
    commits: [
      {
        commandId: 'priv-1',
        actorId: 'alice',
        entries: [
          { seq: 3, event: SeatCard({ to: 'bob', card: 'QH' }), ts: 11 },
        ],
      },
    ],
    reads: () => true,
    waiting: {},
  });
  expect(JSON.stringify(alice.sent[1])).toContain('"commandId":"priv-1"');
  expect(JSON.stringify(alice.sent[1])).not.toContain('QH');
  expect(JSON.stringify(bob.sent[1])).toContain('"commandId":"priv-1"');
  expect(JSON.stringify(eve.sent[1])).not.toContain('priv-1');
});

test('RT-13: sendDedupReplay keeps commandId for visible or authored committed entries and hides it when fully withheld', () => {
  const pubSent: unknown[] = [];
  const pubEntry: LogEntry = {
    seq: 1,
    event: Secret({ card: 'pub' }),
    actor: { id: 'alice', clientId: 'c1' },
    ts: 1,
  };
  sendDedupReplay(
    (f) => pubSent.push(f),
    'pub-1',
    { kind: 'committed', entries: [pubEntry] },
    { view: (entries) => entriesFor({}, entries, 'alice'), actorId: 'alice' }
  );
  expect(JSON.stringify(pubSent[0])).toContain('"commandId":"pub-1"');

  const module = { audience: (e: unknown) => (SeatCard.is(e) ? [e.to] : null) };
  const dealEntries: LogEntry[] = [
    {
      seq: 2,
      event: SeatCard({ to: 'alice', card: 'AS' }),
      actor: { id: 'alice', clientId: 'c1' },
      ts: 2,
    },
    {
      seq: 3,
      event: SeatCard({ to: 'bob', card: 'KD' }),
      actor: { id: 'alice', clientId: 'c1' },
      ts: 2,
    },
  ];
  const aliceSent: unknown[] = [];
  const bobSent: unknown[] = [];
  const eveSent: unknown[] = [];
  const dealPrior: CommandDedupOutcome = {
    kind: 'committed',
    entries: dealEntries,
  };
  sendDedupReplay((f) => aliceSent.push(f), 'deal-1', dealPrior, {
    view: (entries) => entriesFor(module, entries, 'alice'),
    actorId: 'alice',
  });
  sendDedupReplay((f) => bobSent.push(f), 'deal-1', dealPrior, {
    view: (entries) => entriesFor(module, entries, 'bob'),
    actorId: 'bob',
  });
  sendDedupReplay((f) => eveSent.push(f), 'deal-1', dealPrior, {
    view: (entries) => entriesFor(module, entries, 'eve'),
    actorId: 'eve',
  });
  expect(JSON.stringify(aliceSent[0])).toContain('"commandId":"deal-1"');
  expect(JSON.stringify(aliceSent[0])).not.toContain('KD');
  expect(JSON.stringify(bobSent[0])).toContain('"commandId":"deal-1"');
  expect(JSON.stringify(bobSent[0])).not.toContain('AS');
  expect(JSON.stringify(eveSent[0])).not.toContain('deal-1');
  expect(JSON.stringify(eveSent[0])).not.toContain('AS');
  expect(JSON.stringify(eveSent[0])).not.toContain('KD');

  const anonSent: unknown[] = [];
  const anonPrior: CommandDedupOutcome = {
    kind: 'committed',
    entries: [{ seq: 4, event: SeatCard({ to: 'alice', card: 'AS' }), ts: 3 }],
  };
  sendDedupReplay((f) => anonSent.push(f), 'anon-1', anonPrior, {
    view: (entries) => entriesFor(module, entries, 'eve'),
  });
  expect(JSON.stringify(anonSent[0])).not.toContain('anon-1');
  expect(JSON.stringify(anonSent[0])).not.toContain('AS');
});
