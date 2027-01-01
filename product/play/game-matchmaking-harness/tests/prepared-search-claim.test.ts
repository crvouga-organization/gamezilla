import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type {
  MutationArgs,
  MutationDb,
} from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  readStandaloneDeviceControl,
  takeMultiplayerDeviceControlMutation as take,
} from '@product/game-matchmaking-shared/multiplayer-device-control';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { withdrawPreparedOpponentSearchMutation as withdraw } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import {
  activate,
  control,
  openSearch,
  prepare,
  unavailable,
} from './prepared-opponent-search-fixture';

type Fixture = Awaited<ReturnType<typeof openSearch>>;

async function ahead(
  f: Fixture,
  capture: boolean,
  input: MutationArgs<typeof search> = activate
) {
  const reads = attachRequestReadScope<MutationDb>({
    query: (q) => f.db.query(q),
    run: (q) => f.db.run(q),
  });
  search.readAhead?.(reads, input, f.env);
  await readStandaloneDeviceControl(reads, f.env.actorId);
  return () =>
    f.db.transaction(async (raw) => {
      const source = propagateRequestMeta<MutationDb>(reads, {
        query: (q) => raw.query(q),
        run: (q) => raw.run(q),
      });
      const wrapped = wrapMutationDb(source, f.env, {
        skipReturningForRun: (table) =>
          !capture && table === 'chess_multiplayer_device_control',
      });
      await search.run({ tx: wrapped.tx, env: f.env }, input);
      return wrapped.getCapture().tables;
    });
}

async function checkIdle(f: Fixture) {
  expect(await f.waiting()).toEqual([]);
  expect(await f.projected()).toEqual([]);
  expect(await f.requested()).toEqual([]);
  expect(
    await f.db.query(
      sql<{ id: string }>`SELECT id FROM matchmaking_active_partitions`
    )
  ).toEqual([]);
  expect(
    await f.db.query(
      sql<{
        id: string;
      }>`SELECT id FROM matchmaking_owners WHERE current_id IS NOT NULL`
    )
  ).toEqual([]);
}

test.each([false, true])(
  'an independent first claim with identical proof cannot be attributed to activation, capture %s',
  async (capture) => {
    await using f = await openSearch();
    await f.run(search, prepare);
    const resume = await ahead(f, capture);
    await f.run(take, control);
    await expect(resume()).rejects.toMatchObject({
      code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
    });
    await checkIdle(f);
    expect(
      await f.db.query(
        sql<{ kind: string }>`SELECT kind FROM matchmaking_requests`
      )
    ).toEqual([{ kind: 'prepare' }]);
    expect(
      await f.db.query(sql<{ client_id: string; epoch: number }>`
      SELECT client_id, epoch FROM chess_multiplayer_device_control`)
    ).toEqual([{ client_id: control.clientId, epoch: 1 }]);
  }
);

test('the locked owner check rejects a transferred and restored controller without writing it', async () => {
  await using f = await openSearch();
  await f.run(take, control);
  await f.run(search, prepare);
  const resume = await ahead(f, false);
  await f.run(take, { clientId: 'other', token: 'other-proof' });
  await f.run(take, control);
  await expect(resume()).rejects.toMatchObject({
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  });
  await checkIdle(f);
  expect(
    await f.db.query(sql<{ client_id: string; epoch: number }>`
    SELECT client_id, epoch FROM chess_multiplayer_device_control`)
  ).toEqual([{ client_id: control.clientId, epoch: 3 }]);
});

test('only a first claim publishes a controller change, never verification or withdrawal', async () => {
  await using f = await openSearch();
  await f.run(search, prepare);
  expect(await f.run(search, activate)).toContain(
    'chess_multiplayer_device_control'
  );
  expect(await f.run(withdraw, f.stop)).not.toContain(
    'chess_multiplayer_device_control'
  );
  const requestId = prepare.requestId + '-next';
  await f.run(search, { ...prepare, requestId });
  expect(await f.run(search, { ...activate, requestId })).not.toContain(
    'chess_multiplayer_device_control'
  );
  expect(await f.waiting()).toEqual([{ id: f.ticket(requestId) }]);
});

test('a withdrawal committed after readAhead fences the pending activation', async () => {
  await using f = await openSearch();
  await f.run(search, prepare);
  const resume = await ahead(f, false);
  await f.run(withdraw, f.stop);
  await expect(resume()).rejects.toMatchObject(unavailable);
  await checkIdle(f);
  expect(
    await f.db.query(sql<{ kind: string }>`
    SELECT kind FROM matchmaking_requests ORDER BY kind`)
  ).toEqual([{ kind: 'begin' }, { kind: 'prepare' }, { kind: 'withdraw' }]);
});

test('a concurrent activation replays the winning begin without another claim or publication', async () => {
  await using f = await openSearch();
  await f.run(search, prepare);
  const resume = await ahead(f, false);
  await f.run(search, activate);
  const original = await f.projected();
  expect(await resume()).toEqual([]);
  expect(await f.projected()).toEqual(original);
  expect(await f.requested()).toHaveLength(1);
  expect(await f.waiting()).toHaveLength(1);
});

test('overlapping preparations cannot replace authority or renew the deadline', async () => {
  await using f = await openSearch();
  const replay = await ahead(f, true, prepare);
  const other = await ahead(f, true, {
    ...prepare,
    spaceControl: { ...control, token: 'other-proof' },
  });
  await f.run(search, prepare);
  f.at(14_999);
  expect(await replay()).toEqual([]);
  await expect(other()).rejects.toMatchObject(unavailable);
  f.at(15_000);
  await expect(f.run(search, activate)).rejects.toMatchObject(unavailable);
  await checkIdle(f);
});
