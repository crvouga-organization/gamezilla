import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  stopFindingOpponentMutation,
  withdrawPreparedOpponentSearchMutation as withdraw,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { MUTATION_ACTIONS } from '@product/permissions-shared/mutation-actions';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
} from '@product/permissions-shared/permission-policy';
import {
  seedAccess,
  uniformTestLimit,
} from '@product/permissions-shared/world';
import {
  CURRENT_CONTROL,
  deviceControlFixture,
  OLD_CONTROL,
} from './device-control-fixture';

const intent = {
  requestId: `${CASE_NOW_MS}:find`,
  spaceId: 'own-space',
  spaceControl: OLD_CONTROL,
  stakes: 'casual',
} as const;
const direct = { ...intent, timeControl: 'four-seat-reference/3+2' };
const again = { ...intent, gameId: 'four-people' };
const prepare = { ...direct, phase: 'prepare' } as const;
const activate = { ...direct, phase: 'activate' } as const;
const unavailable = { code: 'CHESS_UNAVAILABLE' };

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
    expect((await parseStandardSchema(withdraw.args, { ...args, ...extra })).ok).toBe(false);
});

async function finished() {
  const f = await deviceControlFixture();
  await f.db.run(sql`UPDATE chess_multiplayer_games
    SET outcome = 'draw', rematch_offer_by = 'bob', rematch_votes = '["bob"]'`);
  const waiting = () =>
    f.db.query(sql<{
      search_id: string;
      time_control: string;
      space_id: string;
      stakes: string;
    }>`
    SELECT search_id, time_control, space_id, stakes FROM chess_opponent_searches
    WHERE standing = 'waiting' AND deleted_at IS NULL`);
  return { ...f, waiting, [Symbol.asyncDispose]: () => f.db.disconnect() };
}

test('the online contract accepts one source of terms and requires a phase', async () => {
  expect(MULTIPLAYER_MUTATIONS).toContain(search);
  expect(search).toMatchObject({
    name: 'preparedOpponentSearch@v1',
    requiresOnline: true,
    pendingUx: 'pending',
  });
  for (const args of [
    prepare,
    activate,
    { ...again, phase: 'activate' },
  ] as const)
    expect(await parseStandardSchema(search.args, args)).toEqual({
      ok: true,
      value: args,
    });
  for (const args of [
    direct,
    { ...intent, phase: 'prepare' },
    { ...activate, ...again },
    { ...prepare, phase: 'begin' },
    { ...prepare, stakes: 'RATED' },
    { ...prepare, timeControl: 'X'.repeat(33) },
    { ...again, phase: 'prepare', gameId: '' },
    { ...prepare, requestId: '' },
    { ...prepare, spaceControl: { clientId: 'client' } },
  ])
    expect((await parseStandardSchema(search.args, args)).ok).toBe(false);
});

test('a new opponent uses the owned game’s clock and ends its rematch only on activation', async () => {
  await using f = await finished();
  const next = { ...again, phase: 'activate' } as const;
  await f.run(search, { ...again, phase: 'prepare' });
  await expect(f.run(search, activate)).rejects.toMatchObject(unavailable);
  expect(await f.game()).toMatchObject({
    revision: 0,
    rematch_offer_by: 'bob',
  });
  expect(await f.waiting()).toEqual([]);
  expect(
    await f.db.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
  ).toEqual([]);
  await f.db.run(
    sql`UPDATE chess_multiplayer_games SET time_control = 'four-seat-reference/5+0'`
  );
  await expect(f.run(search, next)).rejects.toMatchObject(unavailable);
  await f.db.run(
    sql`UPDATE chess_multiplayer_games SET time_control = ${direct.timeControl}, white_id = 'outsider'`
  );
  for (const phase of ['prepare', 'activate'] as const)
    await expect(f.run(search, { ...again, phase })).rejects.toMatchObject({
      code: 'CHESS_GAME_UNAVAILABLE',
    });
  await f.db.run(
    sql`UPDATE chess_multiplayer_games SET white_id = ${f.env.actorId}`
  );
  await f.run(search, next);
  await f.run(search, next);
  expect(await f.waiting()).toEqual([
    {
      search_id: opponentSearchId(f.env.actorId, intent.requestId),
      time_control: direct.timeControl,
      space_id: intent.spaceId,
      stakes: intent.stakes,
    },
  ]);
  expect(await f.game()).toMatchObject({ revision: 1, rematch_offer_by: '' });
  expect(
    await f.db.query(
      sql<{
        rematch_votes: string | null;
      }>`SELECT rematch_votes FROM chess_multiplayer_games`
    )
  ).toEqual([{ rematch_votes: null }]);
});

test('a reservation cannot be redefined or activated by another identity or with different terms', async () => {
  await using f = await finished();
  await f.run(search, prepare);
  for (const phase of ['prepare', 'activate'] as const) {
    for (const changes of [
      { stakes: 'rated' as const },
      { stakes: undefined },
      { timeControl: 'four-seat-reference/5+0' },
      { spaceId: undefined },
      { spaceId: 'other-space' },
      { spaceControl: undefined },
      { spaceControl: { ...OLD_CONTROL, clientId: 'another' } },
      { spaceControl: { ...OLD_CONTROL, token: 'another' } },
    ])
      await expect(
        f.run(search, { ...direct, ...changes, phase })
      ).rejects.toMatchObject(unavailable);
  }
  for (const changes of [
    { deviceId: 'new' },
    { accountId: 'new' },
    { actorId: 'new' },
  ]) {
    await expect(
      f.db.transaction((tx) =>
        search.run({ tx, env: { ...f.env, ...changes } }, activate)
      )
    ).rejects.toMatchObject(unavailable);
  }
  await expect(
    f.run(search, { ...activate, requestId: 'new' })
  ).rejects.toMatchObject(unavailable);
  expect(
    await f.db.query(sql<{ id: string }>`SELECT id FROM matchmaking_requests`)
  ).toHaveLength(1);
  expect(await f.waiting()).toEqual([]);
  await f.run(search, activate);
  expect(await f.waiting()).toHaveLength(1);
});

test('both phases require a supported game, a free slot and current space control', async () => {
  await using f = await finished();
  await expect(
    f.run(search, { ...prepare, timeControl: 'not-offered' })
  ).rejects.toMatchObject({ code: 'CHESS_TIME_CONTROL_NOT_OFFERED' });
  await expect(
    f.run(search, { ...prepare, spaceId: 'other-space' })
  ).rejects.toThrow();
  await expect(
    f.run(search, { ...prepare, spaceControl: undefined })
  ).rejects.toMatchObject({ code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' });
  expect(
    await f.db.query(sql<{ id: string }>`SELECT id FROM matchmaking_requests`)
  ).toEqual([]);
  await f.run(search, prepare);
  await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'ongoing'`);
  for (const args of [prepare, activate])
    await expect(f.run(search, args)).rejects.toMatchObject({
      code: 'limit_reached',
    });
  await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'draw'`);
  f.transfer();
  for (const args of [prepare, activate])
    await expect(f.run(search, args)).rejects.toMatchObject({
      code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
    });
  f.transfer(OLD_CONTROL);
  await f.db.run(
    sql`UPDATE spaces SET stopped_at = '2026-12-01T00:00:00Z' WHERE id = 'own-space'`
  );
  await expect(f.run(search, activate)).rejects.toMatchObject({
    code: 'CHESS_SPACE_REQUIRED',
  });
  expect(await f.waiting()).toEqual([]);
  expect(await f.game()).toMatchObject({ rematch_offer_by: 'bob' });
});

test.each(['permission', 'allowance'])(
  'both phases enforce the current %s',
  async (gate) => {
    await using f = await finished();
    await f.run(search, prepare);
    const policy =
      gate === 'permission'
        ? {
            ...DEFAULT_PERMISSION_POLICY,
            restrictions: {
              ...DEFAULT_PERMISSION_POLICY.restrictions,
              noSearch: {
                when: 'always' as const,
                deny: [PERMISSION.matchmakingUse],
                reason: 'restricted' as const,
              },
            },
          }
        : buildPermissionPolicy({
            usageLimits: { matchedGames: uniformTestLimit(1) },
          });
    await seedAccess(f.db, {
      input: { [DMN_INPUT.who]: 'account without a subscription' },
      nowMs: CASE_NOW_MS,
      policy,
    });
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET created_at = ${new Date(CASE_NOW_MS).toISOString()}`
    );
    for (const args of [
      { ...prepare, requestId: `${CASE_NOW_MS}:next` },
      activate,
    ])
      await expect(f.run(search, args)).rejects.toMatchObject({
        code: gate === 'permission' ? 'restricted' : 'quota_exhausted',
      });
    expect(await f.waiting()).toEqual([]);
  }
);

test.each(['before', 'after'])(
  'a Stop %s preparation wins without cancelling a different wait',
  async (when) => {
    await using f = await finished();
    if (when === 'after') await f.run(search, prepare);
    const stop = {
      ...intent,
      requestId: `${CASE_NOW_MS}:withdraw`,
      searchId: opponentSearchId(f.env.actorId, intent.requestId),
      pendingFind: intent.requestId,
    };
    await f.run(findOpponentMutation, {
      ...direct,
      requestId: `${CASE_NOW_MS}:other`,
      stakes: 'rated',
    });
    await f.run(stopFindingOpponentMutation, stop);
    for (const args of [prepare, activate])
      await expect(f.run(search, args)).rejects.toMatchObject(unavailable);
    await expect(
      f.run(search, { ...prepare, requestId: stop.requestId })
    ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
    expect(await f.waiting()).toMatchObject([
      {
        search_id: opponentSearchId(f.env.actorId, `${CASE_NOW_MS}:other`),
        stakes: 'rated',
      },
    ]);
  }
);

type Interruption =
  | 'expiry'
  | 'control'
  | 'host'
  | 'expiry during authority read';

async function interruptSpaceActivation(
  f: Awaited<ReturnType<typeof finished>>,
  interruption: Interruption
) {
  let elapsed = 14_999;
  let projected = false;
  const env = {
    ...f.env,
    serverNow: () => new Date(CASE_NOW_MS + elapsed),
    rooms: {
      ...f.env.rooms,
      async read(topic: string) {
        const state = await f.env.rooms.read(topic);
        if (projected && interruption === 'expiry during authority read')
          elapsed = 15_000;
        return state;
      },
    },
  };
  await f.db.transaction(async (raw) => {
    const tx = attachRequestReadScope(
      propagateRequestMeta<MutationDb>(raw, {
        query: (statement) => raw.query(statement),
        async run(statement) {
          const result = await raw.run(statement);
          if (statement.sql.includes('INSERT INTO chess_opponent_searches')) {
            projected = true;
            if (interruption === 'expiry') elapsed = 16_000;
            if (interruption === 'control') f.transfer();
            if (interruption === 'host')
              await raw.run(
                sql`UPDATE spaces SET host_member_id = 'bob', host_id = 'bob' WHERE id = 'own-space'`
              );
          }
          return result;
        },
      })
    );
    await search.run({ tx, env }, { ...again, phase: 'activate' });
  });
}

test.each([
  ['expiry', 'CHESS_UNAVAILABLE'],
  ['expiry during authority read', 'CHESS_UNAVAILABLE'],
  ['control', 'MULTIPLAYER_DEVICE_CONTROL_CHANGED'],
  ['host', 'CHESS_SPACE_REQUIRED'],
] as const)(
  'late loss of space admission rolls back the wait and rematch on %s',
  async (change, code) => {
    await using f = await finished();
    await f.run(search, { ...again, phase: 'prepare' });
    await expect(interruptSpaceActivation(f, change)).rejects.toMatchObject({
      code,
    });
    expect(await f.waiting()).toEqual([]);
    expect(
      await f.db.query(sql<{ id: string }>`SELECT id FROM matchmaking_waiting`)
    ).toEqual([]);
    expect(
      await f.db.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
    ).toEqual([]);
    expect(
      await f.db.query(
        sql<{ kind: string }>`SELECT kind FROM matchmaking_requests`
      )
    ).toEqual([{ kind: 'prepare' }]);
    expect(await f.game()).toMatchObject({
      revision: 0,
      rematch_offer_by: 'bob',
    });
    expect(
      await f.db.query(
        sql<{
          rematch_votes: string;
        }>`SELECT rematch_votes FROM chess_multiplayer_games`
      )
    ).toEqual([{ rematch_votes: '["bob"]' }]);
  }
);

test.each(['standalone', 'space'])(
  'pending Stop needs the original device and %s authority even when the caller controls another scope',
  async (mode) => {
    await using f = await finished();
    const standalone = { spaceId: undefined, spaceControl: CURRENT_CONTROL };
    const space = { spaceId: intent.spaceId, spaceControl: OLD_CONTROL };
    const own = mode === 'standalone' ? standalone : space;
    const unrelated = mode === 'standalone' ? space : standalone;
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    await f.run(search, { ...prepare, ...own });
    const stop = {
      ...own,
      requestId: `${CASE_NOW_MS}:withdraw`,
      pendingFind: intent.requestId,
      searchId: opponentSearchId(f.env.actorId, intent.requestId),
    };
    const wrongDevice = () =>
      f.db.transaction((tx) =>
        stopFindingOpponentMutation.run(
          { tx, env: { ...f.env, deviceId: 'different' } },
          stop
        )
      );
    await expect(
      f.run(stopFindingOpponentMutation, { ...stop, ...unrelated })
    ).rejects.toMatchObject(unavailable);
    await expect(wrongDevice()).rejects.toMatchObject(unavailable);
    expect(
      await f.db.query(
        sql<{ kind: string }>`SELECT kind FROM matchmaking_requests`
      )
    ).toEqual([{ kind: 'prepare' }]);
    await f.run(search, { ...activate, ...own });
    await expect(wrongDevice()).rejects.toMatchObject(unavailable);
    expect(await f.waiting()).toHaveLength(1);
    await f.run(stopFindingOpponentMutation, stop);
    expect(await f.waiting()).toEqual([]);
  }
);

test.each(['standalone', 'space'])(
  'an exact %s withdrawal cannot spend another reservation as its Stop ID',
  async (mode) => {
    await using f = await finished();
    const scope =
      mode === 'standalone'
        ? { spaceId: undefined, spaceControl: CURRENT_CONTROL }
        : { spaceId: intent.spaceId, spaceControl: OLD_CONTROL };
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    await f.run(search, { ...prepare, ...scope });
    await f.run(search, {
      ...prepare,
      ...scope,
      requestId: `${CASE_NOW_MS}:other`,
    });
    const stop = {
      ...scope,
      requestId: `${CASE_NOW_MS}:other`,
      pendingFind: intent.requestId,
      searchId: opponentSearchId(f.env.actorId, intent.requestId),
    };
    await expect(
      f.run(stopFindingOpponentMutation, stop)
    ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
    await f.run(stopFindingOpponentMutation, {
      ...stop,
      requestId: `${CASE_NOW_MS}:withdraw`,
    });
    await expect(
      f.run(search, { ...activate, ...scope })
    ).rejects.toMatchObject(unavailable);
    await f.run(search, {
      ...activate,
      ...scope,
      requestId: `${CASE_NOW_MS}:other`,
    });
    expect(await f.waiting()).toMatchObject([
      { search_id: opponentSearchId(f.env.actorId, `${CASE_NOW_MS}:other`) },
    ]);
  }
);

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
      await expect(f.run(withdraw, { ...args, ...fields })).rejects.toMatchObject(unavailable);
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
    expect(await f.db.query(sql`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`)).toEqual([]);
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
  await expect(f.run(withdraw, withdrawal(f.env.actorId))).rejects.toMatchObject({
    code: 'restricted',
  });
  await f.run(search, activate);
  expect(await f.waiting()).toHaveLength(1);
});
