import { expect, test } from 'bun:test';
import {
  attachPipelinedCommit,
  attachQueryProjector,
  attachSnapshotCompanion,
  copySnapshotCompanion,
  getSnapshotCompanion,
  hasPipelinedCommit,
  queryProjector,
  type SnapshotCompanionReader,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import {
  attachRequestReadScope,
  bumpRequestReadVersion,
  createStatementCache,
  getRequestReadScope,
  propagateRequestMeta,
  requestReadSharing,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { accounts } from './sqlite-fixture';

test('watch projections and their versions stay on the owning connection', async () => {
  using alice = accounts('alice');
  using bob = accounts('bob');
  const query = sql<{ id: string }>`SELECT id FROM accounts`;
  expect(queryProjector(alice.client)).toBeUndefined();
  attachQueryProjector(alice.client, {
    version: () => 'alice-1',
    read: () => alice.client.query(query),
  });
  expect(queryProjector(bob.client)).toBeUndefined();
  attachQueryProjector(bob.client, {
    version: () => 'bob-1',
    read: () => bob.client.query(query),
  });
  for (const [client, id] of [
    [alice.client, 'alice'],
    [bob.client, 'bob'],
  ] as const) {
    const projector = queryProjector(client);
    if (!projector) throw new Error('Missing connection projector');
    expect(projector.version()).toBe(id + '-1');
    expect(
      await projector.read({
        sql: query.sql,
        values: query.values,
        projection: { kind: 'watch', version: projector.version(), base: null },
      })
    ).toEqual([{ id }]);
  }
});

test('statement reuse never crosses connections and evicts the least recently used SQL', () => {
  using a = accounts('a');
  using b = accounts('b');
  const lookup = createStatementCache((db: typeof a.db, text) =>
    db.prepare(text)
  );
  const text = 'SELECT id FROM accounts';
  const held = lookup(a.db, text);
  expect(held.all()).toEqual([{ id: 'a' }]);
  expect(lookup(b.db, text).all()).toEqual([{ id: 'b' }]);
  const cold = lookup(a.db, 'SELECT 0');
  for (let i = 1; i < 255; i++) lookup(a.db, 'SELECT ' + String(i));
  expect(lookup(a.db, text)).toBe(held);
  lookup(a.db, 'SELECT 255');
  expect(lookup(a.db, 'SELECT 0')).not.toBe(cold);
  expect(lookup(a.db, text)).toBe(held);
});

test('distinct version keys cannot reuse the same row slot even when counters match', async () => {
  const scope = attachRequestReadScope({});
  await requestReadSharing.shareRows(
    scope,
    'account-A',
    'profile',
    async () => [{ id: 'A' }]
  );
  expect(
    requestReadSharing.getRows(scope, 'account-B', 'profile')
  ).toBeUndefined();
  expect(
    await requestReadSharing.shareRows(
      scope,
      'account-B',
      'profile',
      async () => [{ id: 'B' }]
    )
  ).toEqual([{ id: 'B' }]);
});

test('stale request rejection cannot delete a newer in-flight read after invalidation', async () => {
  const scope = attachRequestReadScope({});
  const read = Promise.withResolvers<{ id: string }[]>();
  const old = requestReadSharing.shareRows(
    scope,
    'accounts',
    'profile',
    () => read.promise
  );
  const unexpected = async () => {
    throw new Error('duplicate query');
  };
  expect(
    requestReadSharing.shareRows(scope, 'accounts', 'profile', unexpected)
  ).toBe(old);
  bumpRequestReadVersion(scope, 'accounts');
  expect(
    requestReadSharing.getRows(scope, 'accounts', 'profile')
  ).toBeUndefined();
  const next = requestReadSharing.shareRows(
    scope,
    'accounts',
    'profile',
    async () => [{ id: 'new' }]
  );
  read.reject(new Error('expired'));
  await expect(old).rejects.toThrow('expired');
  expect(requestReadSharing.getRows(scope, 'accounts', 'profile')).toBe(next);
  expect(await next).toEqual([{ id: 'new' }]);
  await expect(
    requestReadSharing.shareRows(scope, 'accounts', 'other', unexpected)
  ).rejects.toThrow('duplicate query');
  expect(
    requestReadSharing.getRows(scope, 'accounts', 'other')
  ).toBeUndefined();
});

test('request wrappers preserve metadata while isolating real reads across independent transactions', async () => {
  using store = accounts('A');
  let commits = 0;
  const base = attachPipelinedCommit(
    { ...store.client, dbScope: createPostgresDbScope('team') },
    () => {
      commits++;
    }
  );
  const a = withScopedRequestCache(base);
  const b = withScopedRequestCache(base);
  expect(getRequestReadScope(a)).not.toBe(getRequestReadScope(b));
  requestReadSharing.setBatchQueryNames(a, new Set(['profile']));
  const read = sql<{ balance: number }>`SELECT balance FROM accounts`;
  await a.connect();
  await a.transaction(async (tx) => {
    expect(requestReadSharing.getBatchQueryNames(tx)).toEqual(
      new Set(['profile'])
    );
    await requestReadSharing.shareRows(tx, 'accounts', 'profile', () =>
      tx.query(read)
    );
  }, 'read-only-snapshot');
  expect(await requestReadSharing.getRows(a, 'accounts', 'profile')).toEqual([
    { balance: 500 },
  ]);
  expect(requestReadSharing.getRows(b, 'accounts', 'profile')).toBeUndefined();
  await b.run(sql`UPDATE accounts SET balance=501`);
  expect(await b.prepare(read).query()).toEqual([{ balance: 501 }]);
  expect(await a.query(read)).toEqual([{ balance: 501 }]);
  expect(store.modes).toEqual(['read-only-snapshot']);
  const propagatedCommit = propagateRequestMeta(a, {});
  expect(hasPipelinedCommit({})).toBe(false);
  expect(hasPipelinedCommit(a)).toBe(true);
  expect(hasPipelinedCommit(propagatedCommit)).toBe(true);
  expect(schedulePipelinedCommit(propagatedCommit)).toBe(true);
  expect(commits).toBe(1);
  await b.disconnect();
});

test('snapshot companion attaches, propagates across wrappers, and never overwrites an existing companion', async () => {
  const first: SnapshotCompanionReader = async () => ({
    rows: [],
    companion: [],
  });
  const second: SnapshotCompanionReader = async () => ({
    rows: [],
    companion: null,
  });

  const plain = {};
  expect(getSnapshotCompanion(plain)).toBeUndefined();
  copySnapshotCompanion(plain, {});
  const emptyTarget = propagateRequestMeta(plain, {});
  expect(getSnapshotCompanion(emptyTarget)).toBeUndefined();

  const source = attachSnapshotCompanion({}, first);
  expect(getSnapshotCompanion(source)).toBe(first);

  const propagated = propagateRequestMeta(source, {});
  expect(getSnapshotCompanion(propagated)).toBe(first);

  const own = attachSnapshotCompanion({}, second);
  propagateRequestMeta(source, own);
  expect(getSnapshotCompanion(own)).toBe(second);

  const probe = sql<Record<string, unknown>>`SELECT 1`;
  expect(await getSnapshotCompanion(propagated)?.(probe, probe)).toEqual({
    rows: [],
    companion: [],
  });
  expect(await getSnapshotCompanion(own)?.(probe, probe)).toEqual({
    rows: [],
    companion: null,
  });
});
