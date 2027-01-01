import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  renewOpponentSearchMutation,
  SEARCH_LEASE_MS,
} from '@product/game-matchmaking-shared/search-projection';
import {
  stopFindingOpponentMutation as stop,
  takeControlAndStopOpponentSearchMutation as takeAndStop,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { MUTATION_ACTIONS } from '@product/permissions-shared/mutation-actions';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { seedAccess } from '@product/permissions-shared/world';
import {
  deviceControlFixture,
  CURRENT_CONTROL as laptop,
  OLD_CONTROL as phone,
} from './device-control-fixture';

const first = {
  requestId: 'first',
  timeControl: 'four-seat-reference/5+0',
  spaceControl: phone,
};
const missing = { code: 'CHESS_NO_SEARCH' };
const changed = { code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' };
const reused = { code: 'CHESS_REQUEST_REUSED' };

async function searching() {
  const f = await deviceControlFixture();
  await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
  await f.run(findOpponentMutation, first);
  const searchId = opponentSearchId(f.env.actorId, first.requestId);
  const args = { requestId: 'stop', searchId, spaceControl: laptop };
  const control = () =>
    f.db.query(sql<{ client_id: string; epoch: number }>`
    SELECT client_id, epoch FROM chess_multiplayer_device_control`);
  const waiting = () =>
    f.db.query(sql<{ id: string }>`
    SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`);
  const receipts = () =>
    f.db.query(sql<{ request_id: string }>`
    SELECT request_id FROM matchmaking_requests WHERE kind = 'stop'`);
  return {
    ...f,
    args,
    control,
    waiting,
    receipts,
    [Symbol.asyncDispose]: () => f.db.disconnect(),
  };
}

test('the registered takeover accepts only a confirmed standalone Stop and an exact control proof', async () => {
  expect(MULTIPLAYER_MUTATIONS).toContain(takeAndStop);
  expect(takeAndStop).toMatchObject({
    name: 'takeControlAndStopOpponentSearch@v1',
    requiresOnline: true,
    pendingUx: 'pending',
  });
  expect(MUTATION_ACTIONS[takeAndStop.name]).toBe(PERMISSION.matchmakingStop);
  const args = { requestId: 'stop', searchId: 'search', spaceControl: laptop };
  expect(await parseStandardSchema(takeAndStop.args, args)).toEqual({
    ok: true,
    value: args,
  });
  for (const invalid of [
    { pendingFind: first.requestId },
    { spaceId: 'own-space' },
    { requestId: '' },
    { searchId: '' },
    { searchId: null },
    { spaceControl: undefined },
    { spaceControl: { ...laptop, clientId: '' } },
    { spaceControl: { ...laptop, token: '' } },
    { spaceControl: { ...laptop, expectedToken: 'injected' } },
    { other: true },
  ])
    expect(
      (await parseStandardSchema(takeAndStop.args, { ...args, ...invalid })).ok
    ).toBe(false);
});

test('only an explicit takeover can stop another device’s live search and a replay cannot take a new one', async () => {
  await using f = await searching();
  const { args } = f;
  await expect(f.run(stop, args)).rejects.toMatchObject(changed);
  await expect(
    f.run(stop, { ...args, pendingFind: first.requestId })
  ).rejects.toMatchObject(changed);
  await f.run(takeAndStop, args);
  expect(await f.control()).toEqual([{ client_id: laptop.clientId, epoch: 2 }]);
  expect(await f.waiting()).toEqual([]);
  expect(await f.receipts()).toEqual([{ request_id: args.requestId }]);
  await f.run(findOpponentMutation, {
    ...first,
    requestId: 'new',
    stakes: 'rated',
  });
  const searchId = opponentSearchId(f.env.actorId, 'new');
  await f.run(takeAndStop, args);
  await f.run(takeAndStop, { ...args, searchId });
  expect(await f.control()).toEqual([{ client_id: phone.clientId, epoch: 3 }]);
  expect(await f.waiting()).toEqual([{ id: searchId }]);
  await expect(
    f.run(renewOpponentSearchMutation, { searchId, spaceControl: laptop })
  ).rejects.toMatchObject(changed);
  await f.run(stop, { requestId: 'finish', searchId, spaceControl: phone });
  expect(await f.waiting()).toEqual([]);
});

test('a late Stop and its delayed takeover both fail before changing control after cancellation and replacement', async () => {
  await using f = await searching();
  await expect(f.run(stop, f.args)).rejects.toMatchObject(changed);
  await f.run(stop, {
    ...f.args,
    requestId: 'phone-stop',
    spaceControl: phone,
  });
  for (const mutation of [stop, takeAndStop])
    await expect(f.run(mutation, f.args)).rejects.toMatchObject(missing);
  await f.run(findOpponentMutation, {
    ...first,
    requestId: 'new',
    stakes: 'rated',
  });
  for (const mutation of [stop, takeAndStop])
    await expect(f.run(mutation, f.args)).rejects.toMatchObject(missing);
  expect(await f.control()).toEqual([{ client_id: phone.clientId, epoch: 1 }]);
  expect(await f.receipts()).toEqual([{ request_id: 'phone-stop' }]);
  expect(await f.waiting()).toEqual([
    { id: opponentSearchId(f.env.actorId, 'new') },
  ]);
});

test('a missing or expired confirmed row is refused before a device can request control', async () => {
  await using f = await searching();
  await f.db.run(
    sql`UPDATE chess_opponent_searches SET lease_until_ms = ${CASE_NOW_MS}`
  );
  await expect(f.run(stop, f.args)).rejects.toMatchObject(missing);
  await f.db.run(sql`DELETE FROM chess_opponent_searches`);
  await expect(f.run(stop, f.args)).rejects.toMatchObject(missing);
  expect(await f.waiting()).toEqual([{ id: f.args.searchId }]);
  expect(await f.receipts()).toEqual([]);
});

test('a refused device transfer rolls back the targeted Stop and its receipt', async () => {
  await using f = await searching();
  await f.db.run(
    sql`UPDATE chess_multiplayer_device_control SET deleted_at = ${new Date(CASE_NOW_MS).toISOString()}`
  );
  await expect(f.run(takeAndStop, f.args)).rejects.toMatchObject(changed);
  expect(await f.control()).toEqual([{ client_id: phone.clientId, epoch: 1 }]);
  expect(await f.waiting()).toEqual([{ id: f.args.searchId }]);
  expect(await f.receipts()).toEqual([]);
  await f.db.run(
    sql`UPDATE chess_multiplayer_device_control SET deleted_at = NULL`
  );
  await f.run(takeAndStop, f.args);
  expect(await f.control()).toEqual([{ client_id: laptop.clientId, epoch: 2 }]);
});

test.each([
  ['missing projection', sql`DELETE FROM chess_opponent_searches`],
  [
    'expired lease',
    sql`UPDATE chess_opponent_searches SET lease_until_ms = ${CASE_NOW_MS}`,
  ],
  [
    'missing lease',
    sql`UPDATE chess_opponent_searches SET lease_until_ms = NULL`,
  ],
  ['space', sql`UPDATE chess_opponent_searches SET space_id = 'own-space'`],
  [
    'matched',
    sql`UPDATE chess_opponent_searches SET standing = 'matched', match_id = 'game'`,
  ],
  ['ended', sql`UPDATE chess_opponent_searches SET standing = 'ended'`],
  [
    'replaced owner ticket',
    sql`UPDATE matchmaking_owners SET current_id = 'different'`,
  ],
  ['orphaned projection', sql`DELETE FROM matchmaking_waiting`],
] as const)('takeover is refused for %s', async (_, change) => {
  await using f = await searching();
  await f.db.run(change);
  const before = await f.waiting();
  await expect(f.run(takeAndStop, f.args)).rejects.toMatchObject(missing);
  expect(await f.control()).toEqual([{ client_id: phone.clientId, epoch: 1 }]);
  expect(await f.waiting()).toEqual(before);
  expect(await f.receipts()).toEqual([]);
});

test.each([PERMISSION.matchmakingStop, PERMISSION.matchmakingUse])(
  'a takeover requires %s even when the other permission is granted',
  async (permission) => {
    await using f = await searching();
    await seedAccess(f.db, {
      input: { [DMN_INPUT.who]: 'account without a subscription' },
      nowMs: CASE_NOW_MS,
      policy: {
        ...DEFAULT_PERMISSION_POLICY,
        restrictions: {
          ...DEFAULT_PERMISSION_POLICY.restrictions,
          noTakeover: {
            when: 'always',
            deny: [permission],
            reason: 'restricted',
          },
        },
      },
    });
    if (permission === PERMISSION.matchmakingStop)
      await expect(
        authorizeAppMutation({
          tx: f.db,
          env: f.env,
          name: takeAndStop.name,
          args: f.args,
          serverNow: f.env.now,
        })
      ).rejects.toMatchObject({ code: 'restricted' });
    await expect(f.run(takeAndStop, f.args)).rejects.toMatchObject({
      code: 'restricted',
    });
    expect(await f.control()).toEqual([
      { client_id: phone.clientId, epoch: 1 },
    ]);
    expect(await f.waiting()).toEqual([{ id: f.args.searchId }]);
    expect(await f.receipts()).toEqual([]);
  }
);

test('a takeover cannot spend a Find or a preparation as its Stop request ID', async () => {
  await using f = await searching();
  await f.run(stop, { ...f.args, requestId: 'end', spaceControl: phone });
  const held = {
    ...first,
    requestId: `${CASE_NOW_MS}:held`,
    phase: 'prepare' as const,
  };
  await f.run(preparedOpponentSearchMutation, held);
  await f.run(findOpponentMutation, { ...first, requestId: 'next' });
  const searchId = opponentSearchId(f.env.actorId, 'next');
  for (const requestId of [first.requestId, held.requestId])
    await expect(
      f.run(takeAndStop, { ...f.args, searchId, requestId })
    ).rejects.toMatchObject(reused);
  expect(await f.control()).toEqual([{ client_id: phone.clientId, epoch: 1 }]);
  expect(await f.waiting()).toEqual([{ id: searchId }]);
});

test.each(['chess_opponent_searches', 'chess_multiplayer_device_control'])(
  'expiry during the %s write rolls back the Stop, receipt and takeover',
  async (table) => {
    await using f = await searching();
    let elapsed = SEARCH_LEASE_MS - 1;
    const env = { ...f.env, serverNow: () => new Date(CASE_NOW_MS + elapsed) };
    const run = f.db.transaction(async (raw) => {
      const tx: MutationDb = {
        query: (query) => raw.query(query),
        async run(statement) {
          const result = await raw.run(statement);
          if (statement.sql.includes(`INSERT INTO ${table}`)) elapsed++;
          return result;
        },
      };
      await takeAndStop.run({ tx, env }, f.args);
    });
    await expect(run).rejects.toMatchObject(missing);
    expect(elapsed).toBe(SEARCH_LEASE_MS);
    expect(await f.control()).toEqual([
      { client_id: phone.clientId, epoch: 1 },
    ]);
    expect(await f.waiting()).toEqual([{ id: f.args.searchId }]);
    expect(await f.receipts()).toEqual([]);
    await f.run(takeAndStop, f.args);
    expect(await f.waiting()).toEqual([]);
  }
);
