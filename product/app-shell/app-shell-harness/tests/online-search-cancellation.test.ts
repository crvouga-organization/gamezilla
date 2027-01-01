import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
import { WITHDRAWAL_PATH } from '@platform/sync-engine-shared/v2';
import {
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  MUTATIONS,
  observePhone,
  pairWithBob,
  prepareBob,
  QUICK,
  serverSearch,
  startedTicketIds,
} from './online-search-admission-helpers';
import { holdSearchSocket } from './online-search-socket-helpers';
import {
  fresh,
  online,
  preferRated,
  tap,
  VISIT_MS,
  waiting,
} from './quick-match-helpers';

const STOP = 'multiplayer-cancel-search';
const PLAY = 'browse-game-connect-four';
const PATH = `/api${WITHDRAWAL_PATH}`;

async function trackCancellations(s: OpenHarness) {
  const requests = await s.read((world) => world.harness.loadBalancer.requests);
  const attempts: string[] = [];
  requests.rewrite('alice', 'POST', PATH, async (request) => {
    const batch = present(
      parseMutationsBatchBody(await request.clone().json()),
      'withdrawal batch'
    );
    const row = present(batch.mutations[0], 'withdrawal');
    expect(row.name).toBe('withdrawPreparedOpponentSearch@v1');
    attempts.push(row.args);
    return request;
  });
  return {
    attempts,
    [Symbol.dispose]() {
      requests.rewrite('alice', 'POST', PATH, null);
    },
  };
}

test.each(['socket', 'HTTP'])(
  'Cancel stops the exact waiting ticket before another player arrives during a delayed %s renewal',
  async (transport) => {
    await using s = await fresh();
    await prepareBob(s);
    await online(s);
    using trace = await trackCancellations(s);
    using socket =
      transport === 'socket' ? await holdSearchSocket(s, 'renew') : undefined;
    using phone = await observePhone(s);
    const net = await s.read((world) => world.harness.net);
    await s.apply(tap, PLAY);
    const id = await waiting(s, QUICK);
    await s.advanceTime(500);
    try {
      if (socket)
        expect((await socket.sent('renew', VISIT_MS)).searchId).toBe(id);
      else {
        const before = await s.read(serverSearch, id);
        const hold = net.holdHttp('alice', MUTATIONS, { admitted: true });
        await s.until(() => hold.requestsStarted() > 0, { maxMs: VISIT_MS });
        let answered = false;
        hold.acceptWithoutAnswer(() => {
          answered = true;
        });
        await s.until(() => answered, { maxMs: 4000 });
        expect((await s.read(serverSearch, id)).lease_until_ms).toBeGreaterThan(
          before.lease_until_ms
        );
      }
      await s.apply(tap, STOP);
      await s.advanceTime(1850);
      expect(await s.read(waitingSearchCount)).toBe(0);
      expect(await s.read(serverSearch, id)).toMatchObject({
        standing: 'ended',
      });
      expect(trace.attempts).toHaveLength(1);
      expect(
        JSON.parse(present(trace.attempts[0], 'exact target'))
      ).toMatchObject({
        searchId: id,
        pendingFind: socket
          ? (await socket.sent('activate')).requestId
          : phone.starts[0]?.requestId,
      });
      expect(await pairWithBob(s)).toHaveLength(0);
    } finally {
      net.releaseHttp('alice', MUTATIONS);
      socket?.release();
    }
    await s.advanceTime(1700);
    expect(await s.read(waitingSearchCount)).toBe(1);
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    expect(phone.stops).toEqual([]);
    expect(socket?.steps() ?? []).not.toContain('stop');
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoices).expect.visible();
  },
  120_000
);

test('three missing cancellation replies show an unconfirmed Stop until the same ticket is retried', async () => {
  await using s = await fresh();
  await preferRated(s);
  await online(s);
  await s.advanceTime(750);
  using phone = await observePhone(s);
  using trace = await trackCancellations(s);
  const ui = await s.read(actorUi, 'alice');
  const net = await s.read((world) => world.harness.net);
  const prepare = net.holdHttp('alice', MUTATIONS, { admitted: true });
  const lost = net.holdHttp('alice', PATH, { admitted: true });
  lost.acceptWithoutAnswer();
  try {
    await s.apply(tap, PLAY);
    await s.until(() => prepare.requestsStarted() > 0, { maxMs: VISIT_MS });
    net.releaseHttp('alice', MUTATIONS);
    const activate = net.holdHttp('alice', MUTATIONS, { admitted: true });
    await s.until(() => activate.requestsStarted() === 1, { maxMs: 4000 });
    expect(phone.starts).toMatchObject([
      { phase: 'prepare', timeControl: QUICK },
    ]);
    await s.apply(tap, STOP);
    await s.advanceTime(16_800);
    expect(trace.attempts).toHaveLength(3);
    expect(await s.read(waitingSearchCount)).toBe(0);
    await ui.get('multiplayer-waiting').expect.hidden();
    await ui.get('multiplayer-stop-failed').expect.visible();
  } finally {
    net.releaseHttp('alice', PATH);
    net.releaseHttp('alice', MUTATIONS);
  }
  await s.advanceTime(37_200);
  expect(await s.read(startedTicketIds)).toEqual([]);
  await ui.get('multiplayer-waiting').expect.hidden();
  await ui.get('multiplayer-find').expect.hidden();
  await ui
    .get('multiplayer-stop-failed')
    .expect.text('Couldn’t confirm cancellation', { exact: false });
  await s.apply(tap, 'multiplayer-stop-failed-action');
  await ui.get('multiplayer-find').expect.visible();
  expect(trace.attempts).toHaveLength(4);
  expect(new Set(trace.attempts).size).toBe(1);
  expect(await s.read(waitingSearchCount)).toBe(0);
  await s.apply(tap, 'multiplayer-find');
  await waiting(s, 'connect-four/3+2', 'rated');
  expect(await s.read(startedTicketIds)).toHaveLength(1);
}, 120_000);
