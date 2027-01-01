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
import { readPreparedSearchControl } from '@product/game-matchmaking-shared/prepared-search-control';
import {
  stopFindingOpponentMutation as stop,
  withdrawPreparedOpponentSearchMutation as withdraw,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import {
  activate,
  control,
  openSearch,
  prepare,
  unavailable,
} from './prepared-opponent-search-fixture';

type Fixture = Awaited<ReturnType<typeof openSearch>>;

const incumbent = { clientId: 'other', token: 'other-proof' };
const refused = { code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' };

async function controller(f: Fixture) {
  return f.db.query(sql<{ client_id: string; epoch: number }>`
    SELECT client_id, epoch FROM chess_multiplayer_device_control`);
}

test('a competing Find takes control once when its own search starts and can withdraw it', async () => {
  await using f = await openSearch();
  await f.run(take, incumbent);
  const before = await controller(f);
  expect(await f.run(search, prepare)).toEqual(['matchmaking_requests']);
  expect(await f.run(search, prepare)).toEqual([]);
  expect(await controller(f)).toEqual(before);
  await checkIdle(f);
  await expect(
    f.run(search, { ...activate, stakes: 'casual' })
  ).rejects.toMatchObject(unavailable);
  expect(await controller(f)).toEqual(before);
  expect(await f.run(search, activate)).toContain(
    'chess_multiplayer_device_control'
  );
  expect(await f.run(search, activate)).toEqual([]);
  const claimed = [{ client_id: control.clientId, epoch: 2 }];
  expect(await controller(f)).toEqual(claimed);
  expect(await f.projected()).toMatchObject([
    {
      search_id: f.stop.searchId,
      stakes: 'rated',
      time_control: prepare.timeControl,
    },
  ]);
  expect(await f.run(withdraw, f.stop)).not.toContain(
    'chess_multiplayer_device_control'
  );
  expect(await controller(f)).toEqual(claimed);
  expect(await f.waiting()).toEqual([]);
});

test('a retried activation cannot reclaim a newer search with identical terms', async () => {
  await using f = await openSearch();
  await f.run(take, incumbent);
  await f.run(search, prepare);
  await f.run(search, activate);
  await f.run(stop, f.stop);
  const requestId = prepare.requestId + '-same-terms';
  for (const input of [prepare, activate])
    await f.run(search, { ...input, requestId, spaceControl: incumbent });
  const latest = await f.projected();
  expect(latest).toMatchObject([{ search_id: f.ticket(requestId) }]);
  f.at(10_000);
  for (const retry of [prepare, activate])
    expect(await f.run(search, retry)).toEqual([]);
  expect(await controller(f)).toEqual([
    { client_id: incumbent.clientId, epoch: 3 },
  ]);
  expect(await f.projected()).toEqual(latest);
  expect(await f.requested()).toHaveLength(2);
});

test.each([withdraw, stop])(
  'a competing preparation withdrawn by $name cannot claim the seat on a late activation',
  async (cancel) => {
    await using f = await openSearch();
    await f.run(take, incumbent);
    const before = await controller(f);
    await f.run(search, prepare);
    const resume = await ahead(f, true);
    await f.run(cancel, f.stop);
    await expect(resume()).rejects.toMatchObject(unavailable);
    await expect(f.run(search, activate)).rejects.toMatchObject(unavailable);
    expect(await controller(f)).toEqual(before);
    await checkIdle(f);
  }
);

test.each(['epoch', 'proof', 'search', 'expiry'] as const)(
  'a competing activation cannot claim the seat after a change to %s since read-ahead',
  async (change) => {
    await using f = await openSearch();
    await f.run(take, incumbent);
    await f.run(search, prepare);
    const resume = await ahead(f, true);
    if (change === 'epoch') {
      await f.run(take, control);
      await f.run(take, incumbent);
    } else if (change === 'proof') {
      await f.db.run(
        sql`UPDATE chess_multiplayer_device_control SET token_hash = 'changed'`
      );
    } else if (change === 'expiry') {
      f.at(15_000);
    } else {
      const requestId = prepare.requestId + '-replacement';
      for (const input of [prepare, activate])
        await f.run(search, { ...input, requestId, spaceControl: incumbent });
      await f.run(stop, {
        requestId: 'stop-replacement',
        spaceControl: incumbent,
        searchId: f.ticket(requestId),
      });
    }
    const before = await controller(f);
    await expect(resume()).rejects.toMatchObject(
      change === 'expiry' ? unavailable : refused
    );
    expect(await controller(f)).toEqual(before);
    expect(await f.waiting()).toEqual([]);
    expect(await f.projected()).toEqual([]);
    expect(await f.requested()).toHaveLength(change === 'search' ? 1 : 0);
  }
);

test.each(['proof', 'deadline'] as const)(
  'a change to the %s at the final handoff rolls back the entire competing Find',
  async (change) => {
    await using f = await openSearch();
    await f.run(take, incumbent);
    const before = await controller(f);
    await f.run(search, prepare);
    let reached = false;
    const finish = f.db.transaction(async (raw) => {
      const { tx } = wrapMutationDb(attachRequestReadScope(raw), f.env);
      const intercepted: MutationDb = {
        query: (q) => tx.query(q),
        async run(q) {
          if (!q.sql.includes('UPDATE chess_multiplayer_device_control'))
            return tx.run(q);
          reached = true;
          if (change === 'proof')
            await raw.run(
              sql`UPDATE chess_multiplayer_device_control SET token_hash = 'changed'`
            );
          const result = await tx.run(q);
          if (change === 'deadline') f.at(15_000);
          return result;
        },
      };
      await search.run({ tx: intercepted, env: f.env }, activate);
    });
    await expect(finish).rejects.toMatchObject(
      change === 'proof' ? refused : unavailable
    );
    expect(reached).toBe(true);
    expect(await controller(f)).toEqual(before);
    await checkIdle(f);
  }
);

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
  await readPreparedSearchControl(reads, f.env.actorId, input);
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
