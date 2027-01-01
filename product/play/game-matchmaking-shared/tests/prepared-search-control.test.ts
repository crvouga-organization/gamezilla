import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { takeMultiplayerDeviceControlMutation as take } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { deviceControlFixture } from './device-control-fixture';

const control = { clientId: 'Phone', token: 'é🔑' };
const prepare = {
  phase: 'prepare',
  requestId: `${CASE_NOW_MS}:control`,
  spaceControl: control,
  timeControl: 'four-seat-reference/3+2',
} as const;
const changed = { code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' };
const unavailable = { code: 'CHESS_UNAVAILABLE' };

async function controlled() {
  const f = await deviceControlFixture();
  await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'draw'`);
  await f.run(take, control);
  return { ...f, [Symbol.asyncDispose]: () => f.db.disconnect() };
}

function observeControl(raw: MutationDb) {
  const reads: unknown[][] = [];
  const tx = attachRequestReadScope(
    propagateRequestMeta<MutationDb>(raw, {
      async query(q) {
        const rows = await raw.query(q);
        if (q.sql.includes('FROM chess_multiplayer_device_control'))
          reads.push(rows);
        return rows;
      },
      run: (q) => raw.run(q),
    })
  );
  return { tx, reads };
}

test('each phase shares one projected control read and activation still verifies the owner', async () => {
  await using f = await controlled();
  for (const phase of ['prepare', 'activate'] as const) {
    await f.db.transaction(async (raw) => {
      const { tx, reads } = observeControl(raw);
      const args = { ...prepare, phase };
      search.readAhead?.(tx, args, f.env);
      await search.run(
        { tx, env: f.env },
        { ...args, spaceControl: { ...control } }
      );
      expect(reads[0]).toEqual([{ epoch: 1, deleted_at: null, matches: 1 }]);
      expect(reads.slice(1)).toEqual(
        phase === 'prepare' ? [] : [[{ ok: 1 }], [{ ok: 1 }]]
      );
    });
  }
});

test('control read-ahead is specific to the owner, request, phase, client and token', async () => {
  await using f = await controlled();
  await f.db.transaction(async (raw) => {
    const { tx, reads } = observeControl(raw);
    search.readAhead?.(tx, prepare, f.env);
    search.readAhead?.(tx, prepare, { ...f.env, actorId: 'someone-else' });
    search.readAhead?.(
      tx,
      { ...prepare, requestId: `${CASE_NOW_MS}:other` },
      f.env
    );
    search.readAhead?.(tx, { ...prepare, phase: 'activate' }, f.env);
    for (const spaceControl of [
      { ...control, clientId: 'phone' },
      { ...control, token: 'e\u0301🔑' },
      undefined,
    ]) {
      await expect(
        search.run({ tx, env: f.env }, { ...prepare, spaceControl })
      ).rejects.toMatchObject(changed);
    }
    await search.run({ tx, env: f.env }, prepare);
    expect(reads).toHaveLength(7);
  });
});

test('a deleted or invalid controller is unavailable and a missing proof cannot match', async () => {
  await using f = await controlled();
  await f.run(search, prepare);
  for (const [update, reason] of [
    [
      sql`UPDATE chess_multiplayer_device_control SET client_id = NULL`,
      changed,
    ],
    [
      sql`UPDATE chess_multiplayer_device_control SET client_id = ${control.clientId}, token_hash = NULL`,
      changed,
    ],
    [
      sql`UPDATE chess_multiplayer_device_control SET epoch = NULL`,
      unavailable,
    ],
    [sql`UPDATE chess_multiplayer_device_control SET epoch = 0`, unavailable],
    [sql`UPDATE chess_multiplayer_device_control SET epoch = -1`, unavailable],
    [
      sql`UPDATE chess_multiplayer_device_control SET epoch = 1, deleted_at = ${new Date(CASE_NOW_MS).toISOString()}`,
      unavailable,
    ],
  ] as const) {
    await f.db.run(update);
    for (const phase of ['prepare', 'activate'] as const)
      await expect(f.run(search, { ...prepare, phase })).rejects.toMatchObject(
        reason
      );
  }
  expect(
    await f.db.query(sql<{ id: string }>`SELECT id FROM matchmaking_waiting`)
  ).toEqual([]);
});
