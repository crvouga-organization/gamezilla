import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
import { WITHDRAWAL_PATH } from '@platform/sync-engine-shared/v2';
import {
  givenOpponentSearch,
  pairGameOpponents,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  duringAdmittedStart,
  MUTATIONS,
  observePhone,
  pairWithBob,
  prepareBob,
  QUICK,
  startedTicketIds,
} from './online-search-admission-helpers';
import { holdSearchSocket } from './online-search-socket-helpers';
import {
  fresh,
  online,
  preferRated,
  searchOf,
  tap,
  VISIT_MS,
  waiting,
} from './quick-match-helpers';

const STOP = 'multiplayer-cancel-search';
const PLAY = 'browse-game-connect-four';
const PATH = `/api${WITHDRAWAL_PATH}`;

async function trackWithdrawal(s: OpenHarness, losses: number) {
  const requests = await s.read((w) => w.harness.loadBalancer.requests);
  const attempts: string[] = [];
  requests.rewrite('alice', 'POST', PATH, async (request) => {
    const batch = present(
      parseMutationsBatchBody(await request.clone().json()),
      'withdrawal'
    );
    const row = present(batch.mutations[0], 'a single withdrawal');
    expect(batch.mutations).toHaveLength(1);
    expect(row).toMatchObject({
      name: 'withdrawPreparedOpponentSearch@v1',
      queueId: row.id,
      seq: 1,
    });
    const args: unknown = JSON.parse(row.args);
    assert.record(args, 'withdrawal payload');
    expect(args['requestId']).toBe(row.id);
    attempts.push(row.args);
    if (attempts.length <= losses)
      throw new TypeError('Request lost in transit');
    return request;
  });
  return {
    attempts,
    [Symbol.dispose]() {
      requests.rewrite('alice', 'POST', PATH, null);
    },
  };
}

async function expectWithdrawn(s: OpenHarness, id: unknown) {
  assert.nonEmptyString(id, 'the pending search id');
  const db = await s.read((w) => w.harness.serverSql.sqlClient);
  const row = await s.until(
    async () => {
      const [receipt] = await db.query(sql<{ result: unknown }>`
      SELECT result FROM matchmaking_requests
      WHERE kind = 'begin' AND request_id = ${id}`);
      return receipt;
    },
    { maxMs: 5500 }
  );
  const result = present(
    row,
    'withdrawal reached the server before activation'
  ).result;
  expect(
    typeof result === 'string' ? JSON.parse(result) : result
  ).toMatchObject({ outcome: 'unavailable' });
  expect(await s.read(waitingSearchCount)).toBe(0);
}

async function anotherPlayer(s: OpenHarness, person: string) {
  await s.apply(givenOpponentSearch, person, QUICK);
  expect(await s.read(waitingSearchCount)).toBe(1);
}

async function stillWaiting(
  s: OpenHarness,
  person: string,
  outcomes: 'aborted'[]
) {
  await s.advanceTime(2200);
  await s.apply(pairGameOpponents, person, true);
  const { games } = await s.read(storedMultiplayerSnapshot);
  expect(games.map((game) => game.outcome)).toEqual(outcomes);
  expect(await s.read(waitingSearchCount)).toBe(1);
}

test.each([0, 1, 2])(
  'Back cancels a delayed socket activation after %i lost withdrawal requests',
  async (losses) => {
    await using s = await fresh();
    await prepareBob(s);
    await preferRated(s);
    await online(s);
    using withdrawal = await trackWithdrawal(s, losses);
    using socket = await holdSearchSocket(s, 'activate');
    await s.apply(tap, PLAY);
    const activation = await socket.sent('activate');
    await s.apply(tap, Handles.navBack);
    await expectWithdrawn(s, activation.requestId);
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoices).expect.visible();
    expect(withdrawal.attempts).toHaveLength(losses + 1);
    expect(new Set(withdrawal.attempts).size).toBe(1);
    expect(
      JSON.parse(present(withdrawal.attempts[0], 'a withdrawal'))
    ).toMatchObject({ pendingFind: activation.requestId });
    expect(await s.read(startedTicketIds)).toEqual([]);
    await anotherPlayer(s, 'bob');
    socket.release();
    await socket.verdict('activate', 'CHESS_UNAVAILABLE');
    await stillWaiting(s, 'bob', []);
  },
  120_000
);

test('Cancel gets ahead of a held HTTP activation and restores the saved rated settings', async () => {
  await using s = await fresh();
  await prepareBob(s);
  using phone = await observePhone(s);
  await duringAdmittedStart(s, async (net) => {
    net.releaseHttp('alice', MUTATIONS);
    const hold = net.holdHttp('alice', MUTATIONS, { admitted: true });
    await s.until(() => hold.requestsStarted() > 0, { maxMs: 4000 });
    const pending = present(phone.starts[0], 'prepared quick search');
    expect(pending).toMatchObject({ phase: 'prepare', timeControl: QUICK });
    await s.apply(tap, STOP);
    await expectWithdrawn(s, pending.requestId);
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoices).expect.visible();
    await online(s);
    await s.apply(tap, 'match-settings-connect-four');
    await ui.get('multiplayer-find').expect.visible();
    expect(
      await ui.get('multiplayer-clock-select').attribute('data-value')
    ).toBe('3+2');
    expect(
      await ui.get('multiplayer-stakes-rated').attribute('aria-checked')
    ).toBe('true');
    await anotherPlayer(s, 'bob');
  });
  await stillWaiting(s, 'bob', []);
  await s.apply(tap, 'multiplayer-find');
  const rated = await s.until(searchOf, {
    maxMs: VISIT_MS,
    pred: (row) => row?.standing === 'waiting',
  });
  expect(rated).toMatchObject({
    time_control: 'connect-four/3+2',
    stakes: 'rated',
  });
  expect(await s.read(waitingSearchCount)).toBe(2);
}, 120_000);

test('Back from New opponent prevents a delayed activation from starting a second game', async () => {
  await using s = await fresh();
  await prepareBob(s);
  await preferRated(s);
  await online(s);
  await s.apply(tap, PLAY);
  await waiting(s, QUICK);
  await pairWithBob(s);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs: VISIT_MS });
  await s.advanceTime(36_000);
  await ui.get('game-result-close').expect.visible();
  await s.apply(signInWithGoogle, 'charlie');
  await s.apply(startSpace, 'charlie');
  present(await s.read(readSpaceLink, 'charlie'), 'Charlie’s shared space');
  using socket = await holdSearchSocket(s, 'activate');
  await s.apply(tap, 'multiplayer-new-opponent');
  const activation = await socket.sent('activate');
  await ui.get('multiplayer-waiting').expect.visible();
  await s.apply(tap, Handles.navBack);
  await expectWithdrawn(s, activation.requestId);
  await anotherPlayer(s, 'charlie');
  socket.release();
  await socket.verdict('activate', 'CHESS_UNAVAILABLE');
  await stillWaiting(s, 'charlie', ['aborted']);
}, 120_000);

test.each([1, 2])(
  'Losing %i withdrawal replies preserves a single cancellation and allows a later search',
  async (losses) => {
    await using s = await fresh();
    await prepareBob(s);
    await preferRated(s);
    await online(s);
    const net = await s.read((w) => w.harness.net);
    using withdrawal = await trackWithdrawal(s, 0);
    using socket = await holdSearchSocket(s, 'activate');
    await s.apply(tap, PLAY);
    const activation = await socket.sent('activate');
    const gate = net.holdHttp('alice', PATH, { admitted: true });
    let answered = 0;
    try {
      await s.apply(tap, Handles.navBack);
      await s.until(() => gate.requestsStarted() >= 1, { maxMs: 3000 });
      gate.acceptWithoutAnswer(() => {
        answered++;
      });
      await s.until(() => answered >= 1, { maxMs: 2000 });
      await expectWithdrawn(s, activation.requestId);
      await s.until(() => gate.requestsStarted() === losses + 1, {
        maxMs: 5500,
      });
      await s.until(() => answered === losses + 1, { maxMs: 1200 });
      expect(new Set(withdrawal.attempts).size).toBe(1);
      expect(withdrawal.attempts).toHaveLength(losses + 1);
      const db = await s.read((w) => w.harness.serverSql.sqlClient);
      const receipts = await db.query(sql<{ kind: string }>`
        SELECT kind FROM matchmaking_requests ORDER BY kind`);
      expect(receipts.map((row) => row.kind)).toEqual([
        'begin',
        'prepare',
        'withdraw',
      ]);
    } finally {
      net.releaseHttp('alice', PATH);
    }
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoices).expect.visible();
    await anotherPlayer(s, 'bob');
    socket.release();
    await socket.verdict('activate', 'CHESS_UNAVAILABLE');
    await stillWaiting(s, 'bob', []);
    await online(s);
    await s.apply(tap, 'match-settings-connect-four');
    await ui.get('multiplayer-find').expect.visible();
    await s.apply(tap, 'multiplayer-find');
    const next = await s.until(searchOf, {
      maxMs: VISIT_MS,
      pred: (row) => row?.standing === 'waiting',
    });
    expect(next).toMatchObject({
      time_control: 'connect-four/3+2',
      stakes: 'rated',
    });
    expect(await s.read(waitingSearchCount)).toBe(2);
  },
  120_000
);
