import { afterAll, beforeEach, expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  ALICE,
  CLIENT_ID,
  openReplayHarness,
} from './hostile-mutation-replay-fixture';

const h = await openReplayHarness();

afterAll(async () => {
  await h.state.db.disconnect();
});

beforeEach(async () => {
  await h.reset();
});

async function preparedSearch(nonce: string) {
  const pendingFind = `${h.state.nowMs}:${nonce}`;
  const spaceControl = { clientId: CLIENT_ID, token: 'cancel-me' };
  const searchId = JSON.stringify([ALICE, pendingFind]);
  const stop = {
    requestId: `withdraw-${nonce}`,
    spaceControl,
    pendingFind,
    searchId,
  };
  const phase = (id: string, step: 'prepare' | 'activate') =>
    h.send({
      id,
      name: 'preparedOpponentSearch@v1',
      payload: {
        requestId: pendingFind,
        spaceControl,
        timeControl: '5+0',
        phase: step,
      },
    });
  const withdraw = (
    id: string,
    changes: Readonly<Record<string, unknown>> = {}
  ) =>
    h.send({
      id,
      independent: true,
      name: 'withdrawPreparedOpponentSearch@v1',
      payload: { ...stop, ...changes },
    });
  expect((await phase(`prepare-${nonce}`, 'prepare')).status).toBe('applied');
  return {
    withdraw,
    stop,
    activate: (id: string) => phase(id, 'activate'),
    searchId,
  };
}

async function openSearches() {
  return h.state.db.query(sql<{ id: string }>`
    SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`);
}

test('the independent withdrawal route enforces the authenticated device, ticket and proof before disarming activation', async () => {
  const first = await preparedSearch('first');
  h.state.secondDevice = true;
  try {
    expect((await first.withdraw('other-device')).code).toBe(
      'CHESS_UNAVAILABLE'
    );
  } finally {
    h.state.secondDevice = false;
  }
  expect(
    (await first.withdraw('without-ticket', { pendingFind: undefined })).code
  ).toBe('INVALID_ARGS');
  expect(
    (await first.withdraw('wrong-ticket', { searchId: 'other' })).code
  ).toBe('CHESS_NO_SEARCH');
  expect(
    (
      await first.withdraw('wrong-proof', {
        spaceControl: { clientId: CLIENT_ID, token: 'wrong' },
      })
    ).code
  ).toBe('CHESS_UNAVAILABLE');
  expect((await first.withdraw('withdraw')).status).toBe('applied');
  expect((await first.activate('late-activation')).code).toBe(
    'CHESS_UNAVAILABLE'
  );
  expect(await openSearches()).toEqual([]);
  expect(await h.countRows('outbox_events')).toBe(0);
});

test('a lost activation or withdrawal acknowledgement cannot reopen the wait or cancel its successor', async () => {
  const first = await preparedSearch('first');
  expect((await first.activate('activate')).status).toBe('applied');
  expect(await openSearches()).toEqual([{ id: first.searchId }]);
  expect((await first.withdraw('withdraw')).status).toBe('applied');
  expect(await openSearches()).toEqual([]);
  const next = await preparedSearch('next');
  expect((await next.activate('next-activation')).status).toBe('applied');
  for (const id of ['withdraw', 'retry-withdraw'])
    expect((await first.withdraw(id)).status).toBe('applied');
  for (const id of ['activate', 'retry-activate'])
    expect((await first.activate(id)).status).toBe('applied');
  expect(
    (await next.withdraw('reuse', { requestId: 'withdraw-first' })).code
  ).toBe('CHESS_REQUEST_REUSED');
  expect(await openSearches()).toEqual([{ id: next.searchId }]);
});

test('concurrent activation and independent withdrawal converge on a terminal search', async () => {
  const search = await preparedSearch('race');
  const [activated, withdrawn] = await Promise.all([
    search.activate('activate'),
    search.withdraw('withdraw'),
  ]);
  expect(withdrawn.status).toBe('applied');
  if (activated.status !== 'applied')
    expect(activated.code).toBe('CHESS_UNAVAILABLE');
  expect(await openSearches()).toEqual([]);
  expect((await search.withdraw('withdraw-again')).status).toBe('applied');
  await search.activate('activate-again');
  expect(await openSearches()).toEqual([]);
});

test('simultaneous duplicate withdrawals bind a single receipt to the target', async () => {
  const search = await preparedSearch('duplicate');
  expect((await search.activate('active')).status).toBe('applied');
  const results = await Promise.all([
    search.withdraw('first-envelope'),
    search.withdraw('second-envelope'),
  ]);
  expect(results.map((result) => result.status)).toEqual([
    'applied',
    'applied',
  ]);
  expect(await openSearches()).toEqual([]);
  expect(
    await h.state.db.query(sql<{ kind: string }>`
    SELECT kind FROM matchmaking_requests ORDER BY kind`)
  ).toEqual([{ kind: 'begin' }, { kind: 'prepare' }, { kind: 'withdraw' }]);
});

test.each(['withdrawPreparedOpponentSearch@v1', 'stopFindingChessOpponent'])(
  'withdrawal lost on the return trip can be confirmed by %s on the ordinary queue',
  async (name) => {
    const first = await preparedSearch('delayed');
    await first.activate('activate');
    await first.withdraw(first.stop.requestId);
    const next = await preparedSearch('successor');
    expect((await next.activate('next')).status).toBe('applied');
    const replay = (id: string, payload: typeof first.stop) =>
      h.send({ id, name, payload });
    expect((await replay('recover', first.stop)).status).toBe('applied');
    expect(
      (
        await replay('wrong-target', {
          ...next.stop,
          requestId: first.stop.requestId,
        })
      ).code
    ).toBe('CHESS_REQUEST_REUSED');
    expect(await openSearches()).toEqual([{ id: next.searchId }]);
  }
);
