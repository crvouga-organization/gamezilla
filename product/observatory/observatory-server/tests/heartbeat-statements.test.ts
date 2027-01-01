import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk, type Sql } from '@platform/sql-shared/sql';
import { UserObservatory } from '@product/observatory-server/user-observatory';
import { LIVE_HEARTBEAT_MS } from '@product/observatory-shared/live-reporting';
import { LIVE_SESSIONS_KEPT } from '@product/observatory-shared/live-session';
import { observatoryFixture } from './observatory-fixture';

const BROWSING = { place: 'spaces', activity: 'browsing', game: null } as const;

function verbOf(query: Sql<unknown>): string {
  return query.sql.trimStart().split(/\s+/, 1)[0] ?? '';
}

function recording(db: SqlClient) {
  const sent: string[] = [];
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => {
      sent.push(verbOf(query));
      return db.query(query);
    },
    run: (query) => {
      sent.push(verbOf(query));
      return db.run(query);
    },
    prepare: (query) => db.prepare(query),
    transaction: (body, mode) => {
      sent.push('BEGIN');
      return db.transaction(body, mode);
    },
  };
  return { client, take: () => sent.splice(0) };
}

// regression: live-heartbeat-held-a-transaction-open
test('one read decides admission and throttling, without a transaction', async () => {
  const f = await observatoryFixture();
  try {
    const recorded = recording(f.db);
    const live = new UserObservatory(recorded.client, f.ports);
    const device = { accountId: f.createId(), deviceId: f.createId() };

    expect(await live.heartbeat(device, BROWSING)).toEqual({ watched: false });
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    expect(await live.heartbeat(device, BROWSING)).toEqual({ watched: false });
    expect(recorded.take()).toEqual(['SELECT']);
    f.clock.advance(LIVE_HEARTBEAT_MS / 2);
    expect(await live.heartbeat(device, BROWSING)).toEqual({ watched: false });
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    await live.heartbeat(device, { ...BROWSING, activity: 'playing' });
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    await live.heartbeat(device, { ...BROWSING, game: 'sample-game' });
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    await live.heartbeat(device, { ...BROWSING, game: 'sample-game' });
    expect(recorded.take()).toEqual(['SELECT']);
    await live.heartbeat(device, BROWSING);
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    await live.end(device);
    expect(recorded.take()).toEqual(['UPDATE']);
  } finally {
    await f.db.disconnect();
  }
});

test('with the list of people online full, newcomers are turned away without a write and those listed stay', async () => {
  const f = await observatoryFixture();
  try {
    const recorded = recording(f.db);
    const live = new UserObservatory(recorded.client, f.ports);
    const listed = { accountId: f.createId(), deviceId: f.createId() };
    await live.heartbeat(listed, BROWSING);
    const at = new Date(f.clock.now()).toISOString();
    const others = Array.from({ length: LIVE_SESSIONS_KEPT - 1 }, () =>
      f.createId()
    );
    await f.db.run(sql`INSERT INTO population_live_sessions
      (id, account_id, device_id, place, activity, heartbeat_at, created_at, updated_at)
      VALUES ${bulk(others.map((id) => [id, id, id, 'spaces', 'browsing', at, at, at]))}`);
    recorded.take();

    const newcomer = { accountId: listed.accountId, deviceId: f.createId() };
    expect(await live.heartbeat(newcomer, BROWSING)).toEqual({
      watched: false,
      full: true,
    });
    expect(recorded.take()).toEqual(['SELECT']);
    expect(
      await live.heartbeat(listed, { ...BROWSING, activity: 'playing' })
    ).toEqual({ watched: false });

    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    await live.end(listed);
    expect(await live.heartbeat(newcomer, BROWSING)).toEqual({
      watched: false,
    });
    expect(await live.heartbeat(listed, BROWSING)).toEqual({
      watched: false,
      full: true,
    });
  } finally {
    await f.db.disconnect();
  }
});
