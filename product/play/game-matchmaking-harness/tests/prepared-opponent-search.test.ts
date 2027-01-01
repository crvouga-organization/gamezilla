import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  forgetEarlierSearches,
  REQUESTS_KEPT_MS,
} from '@platform/matchmaking-sql-shared/earlier-searches';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
  ReplicatedMutationInput,
} from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { OpponentRequested } from '@product/game-matchmaking-shared/opponent-requested';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  stopFindingOpponentMutation,
  withdrawPreparedOpponentSearchMutation as withdraw,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  uniqueTables,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const rules: GameRules = {
  id: 'counter',
  recognizes: (position) => position.startsWith('counter:'),
  initial: () => 'counter:0',
  play: () => null,
  legal: () => [],
  replay: () => 'counter:0',
  canWin: () => true,
  moves: () => [],
};
const turnGames = createTurnGames([
  {
    rules,
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counter/',
        notice: { side: String, ending: String, timeoutDraw: String },
      },
      history: { record: () => '' },
    },
  },
]);
const control = { clientId: 'phone', token: 'private-phone-proof' };
const request = {
  requestId: `${CASE_NOW_MS}:original`,
  timeControl: 'counter/5+0',
  stakes: 'rated',
  spaceControl: control,
} as const;
const prepare = { ...request, phase: 'prepare' } as const;
const activate = { ...request, phase: 'activate' } as const;
const unavailable = { code: 'CHESS_UNAVAILABLE' };

function readSearchState(db: SqlClientImplBunSqlite) {
  const waiting = () =>
    db.query(sql<{ id: string }>`
    SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`);
  const projected = () =>
    db.query(sql<{
      search_id: string;
      time_control: string;
      stakes: string;
      lease_until_ms: number;
    }>`
    SELECT search_id, time_control, stakes, lease_until_ms FROM chess_opponent_searches
    WHERE standing = 'waiting' AND deleted_at IS NULL`);
  const requested = () =>
    db.query(sql<{ id: string }>`
    SELECT id FROM outbox_events WHERE type = ${OpponentRequested.type}`);
  return { waiting, projected, requested };
}

async function openSearch() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(
      uniqueTables([
        ...MULTIPLAYER_TABLES,
        ...PROFILE_TABLES,
        ...BILLING_TABLES,
      ])
    )
  );
  await reconcileSqliteSchema(db, matchmakingSchema);
  await reconcileOutbox(db);
  let elapsed = 0;
  const identity = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  );
  const env = {
    ...identity,
    turnGames,
    serverNow: () => new Date(CASE_NOW_MS + elapsed),
  };
  const ticket = (id: string) => opponentSearchId(env.actorId, id);
  const run = <A>(
    mutation: ReplicatedMutationInput<A>,
    args: A,
    actor: MutationEnv = env
  ) =>
    db.transaction(async (raw) => {
      const { tx, getCapture } = wrapMutationDb(
        attachRequestReadScope(raw),
        actor
      );
      await mutation.run({ tx, env: actor }, args);
      return getCapture().tables;
    });
  const stop = {
    requestId: 'stop',
    searchId: ticket(request.requestId),
    pendingFind: request.requestId,
    spaceControl: control,
  };
  return {
    db,
    env,
    ticket,
    stop,
    run,
    ...readSearchState(db),
    at: (ms: number) => {
      elapsed = ms;
    },
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

test('only activation starts a wait, exactly once, with its original identity and a fresh lease', async () => {
  await using f = await openSearch();
  const { serverNow: _server, ...device } = f.env;
  expect(await f.run(preparedOpponentSearchMutation, prepare, device)).toEqual(
    []
  );
  expect(await f.run(preparedOpponentSearchMutation, activate, device)).toEqual(
    []
  );
  await expect(
    f.run(preparedOpponentSearchMutation, activate)
  ).rejects.toMatchObject(unavailable);
  expect(await f.run(preparedOpponentSearchMutation, prepare)).toEqual([
    'matchmaking_requests',
  ]);
  const receipts = await f.db.query(
    sql<{
      request_id: string;
      result: string;
    }>`SELECT request_id, result FROM matchmaking_requests`
  );
  expect(receipts).toHaveLength(1);
  expect(JSON.stringify(receipts)).not.toContain(control.token);
  expect(receipts[0]?.request_id).not.toBe(request.requestId);
  expect(await f.waiting()).toEqual([]);
  expect(await f.projected()).toEqual([]);
  expect(await f.requested()).toEqual([]);
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_device_control`
    )
  ).toEqual([]);
  f.at(14_999);
  await f.run(preparedOpponentSearchMutation, activate);
  const id = f.ticket(request.requestId);
  expect(await f.waiting()).toEqual([{ id }]);
  const row = [
    {
      search_id: id,
      time_control: request.timeControl,
      stakes: 'rated',
      lease_until_ms: CASE_NOW_MS + 44_999,
    },
  ];
  expect(await f.projected()).toEqual(row);
  f.at(15_001);
  for (const phase of [prepare, activate])
    expect(await f.run(preparedOpponentSearchMutation, phase)).toEqual([]);
  expect(await f.requested()).toHaveLength(1);
  expect(await f.projected()).toEqual(row);
  await f.run(stopFindingOpponentMutation, f.stop);
  await f.run(preparedOpponentSearchMutation, activate);
  expect(await f.waiting()).toEqual([]);
  expect(await f.projected()).toEqual([]);
  expect(await f.requested()).toHaveLength(1);
});

test('duplicate prepare never extends the 15 second server deadline', async () => {
  await using f = await openSearch();
  await f.run(preparedOpponentSearchMutation, prepare);
  f.at(14_999);
  expect(await f.run(preparedOpponentSearchMutation, prepare)).toEqual([]);
  f.at(15_000);
  for (const phase of [activate, prepare, activate])
    await expect(
      f.run(preparedOpponentSearchMutation, phase)
    ).rejects.toMatchObject(unavailable);
  expect(await f.waiting()).toEqual([]);
  expect(await f.requested()).toEqual([]);
});

test('an expired intent cannot start again after both receipts are forgotten', async () => {
  await using f = await openSearch();
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(preparedOpponentSearchMutation, activate);
  await f.run(stopFindingOpponentMutation, f.stop);
  // Retention preserves the owner's most recent wait.
  const next = `${CASE_NOW_MS}:next`;
  for (const input of [prepare, activate])
    await f.run(preparedOpponentSearchMutation, { ...input, requestId: next });
  await f.run(stopFindingOpponentMutation, {
    requestId: 'stop-next',
    searchId: f.ticket(next),
    spaceControl: control,
  });
  const elapsed = REQUESTS_KEPT_MS + 1;
  f.at(elapsed);
  await f.db.transaction((tx) =>
    forgetEarlierSearches(tx, {
      ownerId: f.env.actorId,
      nowMs: CASE_NOW_MS + elapsed,
    })
  );
  expect(await f.db.query(sql`SELECT id FROM matchmaking_requests`)).toEqual([]);
  for (const input of [prepare, activate])
    await expect(
      f.run(preparedOpponentSearchMutation, input)
    ).rejects.toMatchObject(unavailable);
  expect(await f.waiting()).toEqual([]);
  const requestId = `${CASE_NOW_MS + elapsed}:new`;
  for (const input of [prepare, activate])
    await f.run(preparedOpponentSearchMutation, { ...input, requestId });
  expect(await f.waiting()).toHaveLength(1);
});

test('an invalid or out-of-window intent never creates a reservation', async () => {
  await using f = await openSearch();
  for (const requestId of [
    'missing-time',
    'Infinity:original',
    'NaN:original',
    `${CASE_NOW_MS}:`,
    `0${CASE_NOW_MS}:original`,
    `${CASE_NOW_MS - 300_001}:old`,
    `${CASE_NOW_MS + 300_001}:future`,
  ])
    await expect(
      f.run(preparedOpponentSearchMutation, { ...prepare, requestId })
    ).rejects.toMatchObject(unavailable);
  expect(await f.db.query(sql`SELECT id FROM matchmaking_requests`)).toEqual([]);
  expect(await f.waiting()).toEqual([]);
});

test('a first standalone Stop proves just its pending ticket without claiming control', async () => {
  await using f = await openSearch();
  await f.run(preparedOpponentSearchMutation, prepare);
  for (const invalid of [
    { ...f.stop, searchId: f.ticket(`${CASE_NOW_MS}:other`) },
    {
      ...f.stop,
      pendingFind: `${CASE_NOW_MS}:other`,
      searchId: f.ticket(`${CASE_NOW_MS}:other`),
    },
    { ...f.stop, spaceControl: { ...control, token: 'wrong' } },
    { ...f.stop, spaceControl: undefined },
    { ...f.stop, spaceId: 'other' },
  ])
    await expect(f.run(stopFindingOpponentMutation, invalid)).rejects.toThrow();
  await expect(
    f.run(stopFindingOpponentMutation, f.stop, {
      ...f.env,
      deviceId: 'other-device',
    })
  ).rejects.toMatchObject(unavailable);
  await f.run(stopFindingOpponentMutation, f.stop);
  await f.run(stopFindingOpponentMutation, f.stop);
  for (const phase of [activate, prepare])
    await expect(
      f.run(preparedOpponentSearchMutation, phase)
    ).rejects.toMatchObject(unavailable);
  await expect(f.run(findOpponentMutation, request)).rejects.toMatchObject(
    unavailable
  );
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_device_control`
    )
  ).toEqual([]);
  expect(await f.waiting()).toEqual([]);
  expect(await f.requested()).toEqual([]);
  await f.run(preparedOpponentSearchMutation, {
    ...prepare,
    requestId: `${CASE_NOW_MS}:other`,
  });
  await f.run(preparedOpponentSearchMutation, {
    ...activate,
    requestId: `${CASE_NOW_MS}:other`,
  });
  await f.run(stopFindingOpponentMutation, f.stop);
  expect(await f.waiting()).toEqual([{ id: f.ticket(`${CASE_NOW_MS}:other`) }]);
});

test('a first-device withdrawal cannot consume a second device’s pending request as its Stop id', async () => {
  await using f = await openSearch();
  const tablet = { ...f.env, deviceId: 'tablet' };
  const second = {
    ...request,
    requestId: `${CASE_NOW_MS}:second`,
    spaceControl: { clientId: 'tablet', token: 'tablet-proof' },
  };
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(
    preparedOpponentSearchMutation,
    { ...second, phase: 'prepare' },
    tablet
  );
  await expect(
    f.run(stopFindingOpponentMutation, {
      ...f.stop,
      requestId: second.requestId,
    })
  ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
  await expect(
    f.run(stopFindingOpponentMutation, {
      ...f.stop,
      pendingFind: second.requestId,
      searchId: f.ticket(second.requestId),
    })
  ).rejects.toMatchObject(unavailable);
  await f.run(stopFindingOpponentMutation, f.stop);
  await f.run(
    preparedOpponentSearchMutation,
    { ...second, phase: 'activate' },
    tablet
  );
  expect(await f.waiting()).toEqual([{ id: f.ticket(second.requestId) }]);
});

test('preparation requires standalone proof and cannot replace an existing controller', async () => {
  await using f = await openSearch();
  const changed = { code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' };
  await expect(
    f.run(preparedOpponentSearchMutation, {
      ...prepare,
      spaceControl: undefined,
    })
  ).rejects.toMatchObject(changed);
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await expect(
    f.run(preparedOpponentSearchMutation, {
      ...prepare,
      spaceControl: { ...control, token: 'other' },
    })
  ).rejects.toMatchObject(changed);
  await expect(
    f.run(preparedOpponentSearchMutation, activate)
  ).rejects.toMatchObject(unavailable);
  expect(await f.run(preparedOpponentSearchMutation, prepare)).toEqual([
    'matchmaking_requests',
  ]);
  const controller = () =>
    f.db.query(sql<{ epoch: number; updated_at: string }>`
      SELECT epoch, updated_at FROM chess_multiplayer_device_control`);
  const original = await controller();
  f.at(14_999);
  await f.run(preparedOpponentSearchMutation, activate);
  expect(await controller()).toEqual(original);
  expect(await f.waiting()).toEqual([{ id: f.ticket(request.requestId) }]);
});

test('neither a competing device nor a later return to the original controller can inherit activation', async () => {
  await using f = await openSearch();
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await f.run(preparedOpponentSearchMutation, prepare);
  const other = { clientId: 'tablet', token: 'tablet-proof' };
  await f.run(takeMultiplayerDeviceControlMutation, other);
  await expect(
    f.run(preparedOpponentSearchMutation, activate)
  ).rejects.toMatchObject(unavailable);
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await expect(
    f.run(preparedOpponentSearchMutation, activate)
  ).rejects.toMatchObject(unavailable);
  await expect(
    f.run(stopFindingOpponentMutation, f.stop)
  ).rejects.toMatchObject({
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  });
  expect(await f.waiting()).toEqual([]);
});

test('preparing over an expired wait leaves it untouched until activation replaces it', async () => {
  await using f = await openSearch();
  await f.run(findOpponentMutation, { ...request, requestId: 'earlier' });
  const earlier = [{ id: f.ticket('earlier') }];
  f.at(29_999);
  await expect(
    f.run(preparedOpponentSearchMutation, prepare)
  ).rejects.toMatchObject({ code: 'CHESS_ALREADY_LOOKING' });
  f.at(30_000);
  await f.run(preparedOpponentSearchMutation, prepare);
  expect(await f.waiting()).toEqual(earlier);
  await f.run(preparedOpponentSearchMutation, activate);
  expect(await f.waiting()).toEqual([{ id: f.ticket(request.requestId) }]);
});

test.each(['expiry', 'epoch', 'proof'])(
  'standalone activation rolls back a late change to %s with request caching enabled',
  async (change) => {
    await using f = await openSearch();
    if (change !== 'expiry')
      await f.run(takeMultiplayerDeviceControlMutation, control);
    await f.run(preparedOpponentSearchMutation, prepare);
    f.at(14_999);
    let interrupted = false;
    const attempt = f.db.transaction(async (raw) => {
      const wrapped = wrapMutationDb(attachRequestReadScope(raw), f.env);
      const tx = attachRequestReadScope<MutationDb>({
        query: (statement) => wrapped.tx.query(statement),
        async run(statement) {
          const result = await wrapped.tx.run(statement);
          if (statement.sql.includes('INSERT INTO chess_opponent_searches')) {
            interrupted = true;
            if (change === 'expiry') f.at(16_000);
            if (change === 'epoch')
              await raw.run(
                sql`UPDATE chess_multiplayer_device_control SET epoch = epoch + 2`
              );
            if (change === 'proof')
              await raw.run(
                sql`UPDATE chess_multiplayer_device_control SET token_hash = 'replaced'`
              );
          }
          return result;
        },
      });
      await preparedOpponentSearchMutation.run({ tx, env: f.env }, activate);
    });
    await expect(attempt).rejects.toMatchObject(
      change === 'expiry'
        ? unavailable
        : { code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' }
    );
    expect(interrupted).toBe(true);
    expect(await f.waiting()).toEqual([]);
    expect(await f.projected()).toEqual([]);
    expect(await f.requested()).toEqual([]);
    expect(
      await f.db.query(
        sql<{ kind: string }>`SELECT kind FROM matchmaking_requests`
      )
    ).toEqual([{ kind: 'prepare' }]);
    expect(
      await f.db.query(
        sql<{
          epoch: number;
        }>`SELECT epoch FROM chess_multiplayer_device_control`
      )
    ).toEqual(change === 'expiry' ? [] : [{ epoch: 1 }]);
  }
);

test('withdrawal refuses an unreserved search even if its exact controller could use normal Stop', async () => {
  await using f = await openSearch();
  await f.run(findOpponentMutation, request);
  const before = await f.projected();
  await expect(f.run(withdraw, f.stop)).rejects.toMatchObject(unavailable);
  expect(await f.projected()).toEqual(before);
  await f.run(stopFindingOpponentMutation, f.stop);
  expect(await f.waiting()).toEqual([]);
});

test.each(['before', 'after'])(
  'withdrawing %s activation makes only this ticket terminal across retries and a newer wait',
  async (when) => {
    await using f = await openSearch();
    await f.run(preparedOpponentSearchMutation, prepare);
    if (when === 'after') await f.run(preparedOpponentSearchMutation, activate);
    const before = await f.waiting();
    for (const fields of [
      { searchId: f.ticket('other') },
      { requestId: f.stop.pendingFind },
      { spaceControl: { ...control, token: 'wrong' } },
      { spaceControl: undefined },
      { spaceId: 'other' },
    ])
      await expect(f.run(withdraw, { ...f.stop, ...fields })).rejects.toThrow();
    for (const identity of [{ deviceId: 'other' }, { accountId: 'other' }])
      await expect(f.run(withdraw, f.stop, { ...f.env, ...identity })).rejects.toMatchObject(unavailable);
    await expect(f.run(withdraw, f.stop, { ...f.env, actorId: 'other' })).rejects.toMatchObject({ code: 'CHESS_NO_SEARCH' });
    expect(await f.waiting()).toEqual(before);
    f.at(when === 'before' ? 9_000 : 16_000);
    await f.run(withdraw, f.stop);
    expect(await f.run(withdraw, f.stop)).toEqual([]);
    await expect(f.run(withdraw, f.stop, { ...f.env, deviceId: 'other' })).rejects.toMatchObject(unavailable);
    if (when === 'before')
      await expect(f.run(preparedOpponentSearchMutation, activate)).rejects.toMatchObject(unavailable);
    else await f.run(preparedOpponentSearchMutation, activate);
    expect(await f.waiting()).toEqual([]);
    expect(await f.projected()).toEqual([]);
    expect(await f.requested()).toHaveLength(when === 'before' ? 0 : 1);
    const receipts = await f.db.query(sql<{ result: string }>`SELECT result FROM matchmaking_requests`);
    expect(JSON.stringify(receipts)).not.toContain(control.token);
    const next = `${CASE_NOW_MS}:new`;
    await f.run(preparedOpponentSearchMutation, { ...prepare, requestId: next });
    await f.run(preparedOpponentSearchMutation, { ...activate, requestId: next });
    const current = await f.projected();
    await f.run(withdraw, f.stop);
    await f.run(withdraw, { ...f.stop, requestId: 'late-withdrawal' });
    await expect(f.run(withdraw, { ...f.stop, pendingFind: next, searchId: f.ticket(next) })).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
    expect(await f.projected()).toEqual(current);
    expect(await f.waiting()).toEqual([{ id: f.ticket(next) }]);
  }
);

test('a prior Stop or another reservation cannot supply a withdrawal receipt for a live ticket', async () => {
  await using f = await openSearch();
  const other = `${CASE_NOW_MS}:other`;
  await f.run(preparedOpponentSearchMutation, { ...prepare, requestId: other });
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(stopFindingOpponentMutation, { ...f.stop, pendingFind: other, searchId: f.ticket(other) });
  await f.run(preparedOpponentSearchMutation, activate);
  for (const requestId of [f.stop.requestId, other])
    await expect(f.run(withdraw, { ...f.stop, requestId })).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
  expect(await f.waiting()).toEqual([{ id: f.stop.searchId }]);
  await f.run(withdraw, { ...f.stop, requestId: 'independent' });
  expect(await f.waiting()).toEqual([]);
});

test('withdrawal refuses an old controller even after its original credentials are restored', async () => {
  await using f = await openSearch();
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(preparedOpponentSearchMutation, activate);
  await f.run(takeMultiplayerDeviceControlMutation, { clientId: 'tablet', token: 'new' });
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await expect(f.run(withdraw, f.stop)).rejects.toMatchObject({ code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' });
  expect(await f.waiting()).toEqual([{ id: f.stop.searchId }]);
  expect(await f.db.query(sql`SELECT epoch FROM chess_multiplayer_device_control`)).toEqual([{ epoch: 3 }]);
});
