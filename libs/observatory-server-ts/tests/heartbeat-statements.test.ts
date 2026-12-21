import { expect, test } from 'bun:test';
import { UserObservatory } from '@libs/observatory-server-ts/user-observatory';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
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
test('a heartbeat is one read and one write, with no transaction around them', async () => {
  const f = await observatoryFixture();
  try {
    const recorded = recording(f.db);
    const live = new UserObservatory(recorded.client, f.ports);
    const device = { accountId: f.createId(), deviceId: f.createId() };

    expect(await live.heartbeat(device, BROWSING)).toEqual({ watched: false });
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    expect(await live.heartbeat(device, BROWSING)).toEqual({ watched: false });
    expect(recorded.take()).toEqual(['SELECT']);
    f.clock.advance(10_000);
    expect(await live.heartbeat(device, BROWSING)).toEqual({ watched: false });
    expect(recorded.take()).toEqual(['SELECT', 'INSERT']);
    expect(f.notices()).toEqual(['presence']);

    await live.heartbeat(device, { ...BROWSING, activity: 'playing' });
    expect(f.notices()).toEqual(['presence', 'presence']);
  } finally {
    await f.db.disconnect();
  }
});
