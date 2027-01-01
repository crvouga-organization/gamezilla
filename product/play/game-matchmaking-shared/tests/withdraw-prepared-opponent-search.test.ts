import { expect, test } from 'bun:test';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { withdrawPreparedOpponentSearchMutation as withdraw } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { MUTATION_ACTIONS } from '@product/permissions-shared/mutation-actions';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { seedAccess } from '@product/permissions-shared/world';
import {
  CURRENT_CONTROL,
  deviceControlFixture,
  OLD_CONTROL,
} from './device-control-fixture';

const intent = {
  requestId: `${CASE_NOW_MS}:withdraw-target`,
  spaceId: 'own-space',
  spaceControl: OLD_CONTROL,
  timeControl: 'four-seat-reference/3+2',
};
const prepare = { ...intent, phase: 'prepare' } as const;
const activate = { ...intent, phase: 'activate' } as const;
const unavailable = { code: 'CHESS_UNAVAILABLE' };

async function finished() {
  const f = await deviceControlFixture();
  await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'draw'`);
  const waiting = () =>
    f.db.query(sql<{ search_id: string }>`
    SELECT search_id FROM chess_opponent_searches WHERE standing = 'waiting' AND deleted_at IS NULL`);
  return { ...f, waiting, [Symbol.asyncDispose]: () => f.db.disconnect() };
}

function withdrawal(actorId: string) {
  return {
    requestId: 'withdraw',
    pendingFind: intent.requestId,
    searchId: opponentSearchId(actorId, intent.requestId),
    spaceId: intent.spaceId,
    spaceControl: intent.spaceControl,
  };
}

test('only an exact online prepared withdrawal accepts a required pending ticket', async () => {
  expect(MULTIPLAYER_MUTATIONS).toContain(withdraw);
  expect(withdraw).toMatchObject({
    name: 'withdrawPreparedOpponentSearch@v1',
    withdrawal: true,
    requiresOnline: true,
    pendingUx: 'pending',
  });
  expect(MUTATION_ACTIONS[withdraw.name]).toBe(PERMISSION.matchmakingStop);
  const args = withdrawal('alice');
  expect(await parseStandardSchema(withdraw.args, args)).toEqual({
    ok: true,
    value: args,
  });
  for (const extra of [
    { pendingFind: undefined },
    { pendingFind: '' },
    { requestId: '' },
    { searchId: '' },
    { spaceId: '' },
    { spaceControl: { ...OLD_CONTROL, expectedToken: 'takeover' } },
    { spaceControl: { ...OLD_CONTROL, token: '' } },
    { phase: 'activate' },
  ])
    expect(
      (await parseStandardSchema(withdraw.args, { ...args, ...extra })).ok
    ).toBe(false);
});

test.each(['prepare', 'activate'])(
  'a space withdrawal after %s needs the original scope, device and current controller',
  async (phase) => {
    await using f = await finished();
    const args = withdrawal(f.env.actorId);
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    await f.run(search, prepare);
    if (phase === 'activate') await f.run(search, activate);
    const before = await f.waiting();
    for (const fields of [
      { spaceId: undefined, spaceControl: CURRENT_CONTROL },
      { spaceId: 'other-space' },
      { spaceControl: CURRENT_CONTROL },
    ])
      await expect(
        f.run(withdraw, { ...args, ...fields })
      ).rejects.toMatchObject(unavailable);
    f.transfer();
    await expect(f.run(withdraw, args)).rejects.toMatchObject({
      code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
    });
    f.transfer(OLD_CONTROL);
    expect(await f.waiting()).toEqual(before);
    await f.run(withdraw, args);
    await f.run(withdraw, args);
    if (phase === 'prepare')
      await expect(f.run(search, activate)).rejects.toMatchObject(unavailable);
    else await f.run(search, activate);
    expect(await f.waiting()).toEqual([]);
    expect(
      await f.db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
      )
    ).toEqual([]);
  }
);

test('withdrawing a prepared search requires the Stop permission in addition to its exact reservation', async () => {
  await using f = await finished();
  await f.run(search, prepare);
  const policy = {
    ...DEFAULT_PERMISSION_POLICY,
    restrictions: {
      ...DEFAULT_PERMISSION_POLICY.restrictions,
      noWithdrawal: {
        when: 'always' as const,
        deny: [PERMISSION.matchmakingStop],
        reason: 'restricted' as const,
      },
    },
  };
  await seedAccess(f.db, {
    input: { [DMN_INPUT.who]: 'account without a subscription' },
    nowMs: CASE_NOW_MS,
    policy,
  });
  const args = withdrawal(f.env.actorId);
  await expect(
    authorizeAppMutation({
      tx: f.db,
      env: f.env,
      name: withdraw.name,
      args,
      serverNow: f.env.now,
    })
  ).rejects.toMatchObject({ code: 'restricted' });
  await expect(f.run(withdraw, args)).rejects.toMatchObject({
    code: 'restricted',
  });
  await f.run(search, activate);
  expect(await f.waiting()).toHaveLength(1);
});

test('withdrawal rolls back the wait and receipt if space control changes during cancellation', async () => {
  await using f = await finished();
  await f.run(search, prepare);
  await f.run(search, activate);
  const args = withdrawal(f.env.actorId);
  const before = await f.waiting();
  let transferred = false;
  const attempt = f.db.transaction(async (raw) => {
    const tx = attachRequestReadScope<MutationDb>({
      query: (statement) => raw.query(statement),
      async run(statement) {
        const result = await raw.run(statement);
        if (statement.sql.includes('UPDATE chess_opponent_searches')) {
          transferred = true;
          f.transfer();
        }
        return result;
      },
    });
    await withdraw.run({ tx, env: f.env }, args);
  });
  await expect(attempt).rejects.toMatchObject({
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  });
  expect(transferred).toBe(true);
  expect(await f.waiting()).toEqual(before);
  expect(
    await f.db.query(
      sql<{ kind: string }>`SELECT kind FROM matchmaking_requests ORDER BY kind`
    )
  ).toEqual([{ kind: 'begin' }, { kind: 'prepare' }]);
});

test('a space proof cannot stand in for a current host or a checkable room controller', async () => {
  await using f = await finished();
  const args = withdrawal(f.env.actorId);
  await f.run(search, prepare);
  const { rooms: _unavailable, ...env } = f.env;
  await expect(
    f.db.transaction((tx) => withdraw.run({ tx, env }, args))
  ).rejects.toMatchObject(unavailable);
  await f.db.run(
    sql`UPDATE spaces SET host_member_id = 'bob', host_id = 'bob' WHERE id = 'own-space'`
  );
  await expect(f.run(withdraw, args)).rejects.toMatchObject({
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  });
  expect(
    await f.db.query(
      sql<{ kind: string }>`SELECT kind FROM matchmaking_requests`
    )
  ).toEqual([{ kind: 'prepare' }]);
});
