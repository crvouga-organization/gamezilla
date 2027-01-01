import { expect, test } from 'bun:test';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  stopFindingOpponentMutation,
  withdrawPreparedOpponentSearchMutation as withdraw,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  activate,
  control,
  openSearch,
  prepare,
  request,
  unavailable,
} from './prepared-opponent-search-fixture';

test('withdrawal refuses an unreserved search even if its exact controller could use normal Stop', async () => {
  await using f = await openSearch();
  await f.run(findOpponentMutation, request);
  const before = await f.projected();
  await expect(f.run(withdraw, f.stop)).rejects.toMatchObject(unavailable);
  expect(await f.projected()).toEqual(before);
  await f.run(stopFindingOpponentMutation, f.stop);
  expect(await f.waiting()).toEqual([]);
});

async function rejectUnrelatedWithdrawals(
  f: Awaited<ReturnType<typeof openSearch>>
) {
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
    await expect(
      f.run(withdraw, f.stop, { ...f.env, ...identity })
    ).rejects.toMatchObject(unavailable);
  await expect(
    f.run(withdraw, f.stop, { ...f.env, actorId: 'other' })
  ).rejects.toMatchObject({ code: 'CHESS_NO_SEARCH' });
  expect(await f.waiting()).toEqual(before);
}

test.each(['before', 'after'])(
  'withdrawing %s activation makes only this ticket terminal across retries and a newer wait',
  async (when) => {
    await using f = await openSearch();
    await f.run(preparedOpponentSearchMutation, prepare);
    if (when === 'after') await f.run(preparedOpponentSearchMutation, activate);
    await rejectUnrelatedWithdrawals(f);
    f.at(when === 'before' ? 9_000 : 16_000);
    await f.run(withdraw, f.stop);
    expect(await f.run(withdraw, f.stop)).toEqual([]);
    await expect(
      f.run(withdraw, f.stop, { ...f.env, deviceId: 'other' })
    ).rejects.toMatchObject(unavailable);
    if (when === 'before')
      await expect(
        f.run(preparedOpponentSearchMutation, activate)
      ).rejects.toMatchObject(unavailable);
    else await f.run(preparedOpponentSearchMutation, activate);
    expect(await f.waiting()).toEqual([]);
    expect(await f.projected()).toEqual([]);
    expect(await f.requested()).toHaveLength(when === 'before' ? 0 : 1);
    const receipts = await f.db.query(
      sql<{ result: string }>`SELECT result FROM matchmaking_requests`
    );
    expect(JSON.stringify(receipts)).not.toContain(control.token);
    const next = `${CASE_NOW_MS}:new`;
    await f.run(preparedOpponentSearchMutation, {
      ...prepare,
      requestId: next,
    });
    await f.run(preparedOpponentSearchMutation, {
      ...activate,
      requestId: next,
    });
    const current = await f.projected();
    await f.run(withdraw, f.stop);
    await f.run(withdraw, { ...f.stop, requestId: 'late-withdrawal' });
    await expect(
      f.run(withdraw, {
        ...f.stop,
        pendingFind: next,
        searchId: f.ticket(next),
      })
    ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
    expect(await f.projected()).toEqual(current);
    expect(await f.waiting()).toEqual([{ id: f.ticket(next) }]);
  }
);

test('a prior Stop or another reservation cannot supply a withdrawal receipt for a live ticket', async () => {
  await using f = await openSearch();
  const other = `${CASE_NOW_MS}:other`;
  await f.run(preparedOpponentSearchMutation, { ...prepare, requestId: other });
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(stopFindingOpponentMutation, {
    ...f.stop,
    pendingFind: other,
    searchId: f.ticket(other),
  });
  await f.run(preparedOpponentSearchMutation, activate);
  for (const requestId of [f.stop.requestId, other])
    await expect(
      f.run(withdraw, { ...f.stop, requestId })
    ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
  expect(await f.waiting()).toEqual([{ id: f.stop.searchId }]);
  await f.run(withdraw, { ...f.stop, requestId: 'independent' });
  expect(await f.waiting()).toEqual([]);
});

test('withdrawal refuses an old controller even after its original credentials are restored', async () => {
  await using f = await openSearch();
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(preparedOpponentSearchMutation, activate);
  await f.run(takeMultiplayerDeviceControlMutation, {
    clientId: 'tablet',
    token: 'new',
  });
  await f.run(takeMultiplayerDeviceControlMutation, control);
  await expect(f.run(withdraw, f.stop)).rejects.toMatchObject({
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  });
  expect(await f.waiting()).toEqual([{ id: f.stop.searchId }]);
  expect(
    await f.db.query(
      sql<{ epoch: number }>`SELECT epoch FROM chess_multiplayer_device_control`
    )
  ).toEqual([{ epoch: 3 }]);
});

test.each(['formed', 'missing queue row'])(
  'withdrawal leaves a formed match intact and repairs only a dangling wait for %s',
  async (situation) => {
    await using f = await openSearch();
    await f.run(preparedOpponentSearchMutation, prepare);
    await f.run(preparedOpponentSearchMutation, activate);
    if (situation === 'formed')
      await f.db.run(sql`
        UPDATE chess_opponent_searches SET standing = 'matched', match_id = 'already-playing'`);
    else await f.db.run(sql`DELETE FROM matchmaking_waiting`);
    await f.run(withdraw, f.stop);
    await f.run(withdraw, f.stop);
    const state = await f.db.query(sql<{
      standing: string;
      match_id: string | null;
    }>`
      SELECT standing, match_id FROM chess_opponent_searches`);
    expect(state).toEqual([
      situation === 'formed'
        ? { standing: 'matched', match_id: 'already-playing' }
        : { standing: 'ended', match_id: null },
    ]);
  }
);

test('restart can confirm an exact lost withdrawal with legacy Stop while a stale id or missing proof cannot', async () => {
  await using f = await openSearch();
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(withdraw, f.stop);
  expect(await f.run(stopFindingOpponentMutation, f.stop)).toEqual([]);
  const next = `${CASE_NOW_MS}:replacement`;
  for (const phase of [prepare, activate])
    await f.run(preparedOpponentSearchMutation, { ...phase, requestId: next });
  await expect(
    f.run(stopFindingOpponentMutation, {
      ...f.stop,
      pendingFind: next,
      searchId: f.ticket(next),
    })
  ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
  await expect(
    f.run(stopFindingOpponentMutation, {
      ...f.stop,
      spaceControl: undefined,
    })
  ).rejects.toMatchObject(unavailable);
  expect(await f.run(stopFindingOpponentMutation, f.stop)).toEqual([]);
  expect(await f.waiting()).toEqual([{ id: f.ticket(next) }]);
});

test('withdrawal rolls back the wait and receipt if the standalone epoch changes during cancellation', async () => {
  await using f = await openSearch();
  await f.run(preparedOpponentSearchMutation, prepare);
  await f.run(preparedOpponentSearchMutation, activate);
  let transferred = false;
  const attempt = f.db.transaction(async (raw) => {
    const wrapped = wrapMutationDb(attachRequestReadScope(raw), f.env);
    const tx = attachRequestReadScope<MutationDb>({
      query: (statement) => wrapped.tx.query(statement),
      async run(statement) {
        const result = await wrapped.tx.run(statement);
        if (statement.sql.includes('UPDATE chess_opponent_searches')) {
          transferred = true;
          await raw.run(
            sql`UPDATE chess_multiplayer_device_control SET epoch = epoch + 2`
          );
        }
        return result;
      },
    });
    await withdraw.run({ tx, env: f.env }, f.stop);
  });
  await expect(attempt).rejects.toMatchObject({
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  });
  expect(transferred).toBe(true);
  expect(await f.waiting()).toEqual([{ id: f.stop.searchId }]);
  expect(await f.projected()).toHaveLength(1);
  expect(
    await f.db.query(
      sql<{ kind: string }>`SELECT kind FROM matchmaking_requests ORDER BY kind`
    )
  ).toEqual([{ kind: 'begin' }, { kind: 'prepare' }]);
});

test.each(['changed epoch', 'forgotten reservation'])(
  'a receipt alone cannot authorize a restart after a %s or touch the replacement',
  async (change) => {
    await using f = await openSearch();
    await f.run(preparedOpponentSearchMutation, prepare);
    await f.run(preparedOpponentSearchMutation, activate);
    await f.run(withdraw, f.stop);
    if (change === 'changed epoch') {
      await f.run(takeMultiplayerDeviceControlMutation, {
        clientId: 'tablet',
        token: 'new',
      });
      await f.run(takeMultiplayerDeviceControlMutation, control);
    } else {
      await f.db.run(
        sql`DELETE FROM matchmaking_requests WHERE matchmaking_requests.kind = 'prepare'`
      );
    }
    const next = `${CASE_NOW_MS}:new`;
    for (const phase of [prepare, activate])
      await f.run(preparedOpponentSearchMutation, {
        ...phase,
        requestId: next,
      });
    const before = await f.projected();
    const refusal =
      change === 'changed epoch'
        ? { code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' }
        : unavailable;
    for (const command of [withdraw, stopFindingOpponentMutation])
      await expect(f.run(command, f.stop)).rejects.toMatchObject(refusal);
    expect(await f.projected()).toEqual(before);
    expect(await f.waiting()).toEqual([{ id: f.ticket(next) }]);
  }
);
