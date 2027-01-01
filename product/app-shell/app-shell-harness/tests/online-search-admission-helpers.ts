import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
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
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { HarnessNet } from '@product/test-world-harness/net';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  online,
  preferRated,
  searchOf,
  tap,
  VISIT_MS,
} from './quick-match-helpers';

export const QUICK = 'connect-four/5+0';
export const MUTATIONS = '/api/mutations';

export async function startedTicketIds(world: ProductHarness) {
  const rows = await world.harness.serverSql.sqlClient.query(
    sql<{
      result: unknown;
    }>`SELECT result FROM matchmaking_requests WHERE kind = 'begin' ORDER BY created_at, id`
  );
  return rows.flatMap(({ result }) => {
    const receipt: unknown =
      typeof result === 'string' ? JSON.parse(result) : result;
    assert.record(receipt, 'a matchmaking receipt');
    if (receipt['outcome'] !== 'started') return [];
    const id = receipt['participantId'];
    assert.nonEmptyString(id, 'an accepted search ID');
    return [id];
  });
}

export async function serverSearch(world: ProductHarness, id: string) {
  const [row] = await world.harness.serverSql.sqlClient.query(sql<{
    search_id: string;
    standing: string;
    stakes: string;
    time_control: string;
    lease_until_ms: number;
    ended_at: number | null;
  }>`SELECT s.search_id, s.standing, s.stakes, s.time_control, s.lease_until_ms,
      w.ended_at
    FROM chess_opponent_searches s JOIN matchmaking_waiting w ON w.id = s.search_id
    WHERE s.search_id = ${id} AND s.deleted_at IS NULL`);
  return present(row, 'the server search for the admitted ticket');
}

export async function observePhone(s: OpenHarness) {
  const requests = await s.read((world) => world.harness.loadBalancer.requests);
  const starts: { phase: unknown; requestId: unknown; timeControl: unknown }[] =
    [];
  const stops: { searchId: unknown; pendingFind: unknown }[] = [];
  const renewals: unknown[] = [];
  requests.rewrite('alice', 'POST', MUTATIONS, async (request) => {
    const body: unknown = await request.clone().json();
    const batch = present(
      parseMutationsBatchBody(body),
      'an HTTP mutation batch'
    );
    for (const mutation of batch.mutations) {
      if (
        mutation.name !== 'preparedOpponentSearch@v1' &&
        mutation.name !== 'stopFindingChessOpponent' &&
        mutation.name !== 'renewOpponentSearch'
      )
        continue;
      const args: unknown = JSON.parse(mutation.args);
      assert.record(args, 'HTTP mutation arguments');
      const searchId = args['searchId'];
      if (mutation.name === 'preparedOpponentSearch@v1') {
        starts.push({
          phase: args['phase'],
          requestId: args['requestId'],
          timeControl: args['timeControl'],
        });
      }
      if (mutation.name === 'stopFindingChessOpponent')
        stops.push({ searchId, pendingFind: args['pendingFind'] });
      if (mutation.name === 'renewOpponentSearch') renewals.push(searchId);
    }
    return request;
  });
  return {
    starts,
    stops,
    expectRecovery(searchId: string) {
      const pendingFind = starts[0]?.requestId;
      expect(pendingFind).toBeString();
      expect(stops.length).toBeGreaterThan(0);
      for (const stop of stops) expect(stop).toEqual({ searchId, pendingFind });
      expect(renewals).toEqual([]);
      expect(starts).toHaveLength(2);
    },
    [Symbol.dispose]() {
      requests.rewrite('alice', 'POST', MUTATIONS, null);
    },
  };
}

export type PhoneRequests = Awaited<ReturnType<typeof observePhone>>;

export async function duringAdmittedStart<T>(
  s: OpenHarness,
  interrupt: (net: HarnessNet) => Promise<T>
) {
  await preferRated(s);
  await online(s);
  const { net, clock } = await s.read((world) => world.harness);
  const first = net.holdHttp('alice', MUTATIONS, { admitted: true });
  const started = clock.now();
  try {
    await s.apply(tap, 'browse-game-connect-four');
    await s.until(() => first.requestsStarted() > 0, { maxMs: VISIT_MS });
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-waiting').expect.visible();
    await ui
      .get('multiplayer-search-description')
      .expect.text('5+0 Connect Four', { exact: false });
    expect(first.requestsStarted()).toBe(1);
    expect(await s.read(startedTicketIds)).toEqual([]);
    expect(await s.read(searchOf)).toBeNull();
    const result = await interrupt(net);
    expect(clock.now() - started).toBeLessThan(VISIT_MS);
    return result;
  } finally {
    net.releaseHttp('alice', MUTATIONS);
  }
}

export async function loseActivationReply(
  s: OpenHarness,
  phone: PhoneRequests
) {
  return duringAdmittedStart(s, async (net) => {
    net.releaseHttp('alice', MUTATIONS);
    const activate = net.holdHttp('alice', MUTATIONS, { admitted: true });
    await s.until(() => activate.requestsStarted() > 0, { maxMs: 4000 });
    expect(phone.starts).toMatchObject([
      { phase: 'prepare', timeControl: QUICK },
    ]);
    expect(await s.read(startedTicketIds)).toEqual([]);
    expect(await s.read(waitingSearchCount)).toBe(0);
    await s.apply(partition, 'alice:events');
    net.holdHttp('alice', '/api/query');
    try {
      let replyHeld = false;
      activate.acceptWithoutAnswer(() => {
        replyHeld = true;
      });
      await s.until(() => replyHeld, { maxMs: 4000 });
      expect(activate.requestsStarted()).toBe(1);
      expect(phone.starts).toHaveLength(2);
      expect(phone.starts[1]).toMatchObject({
        phase: 'activate',
        timeControl: QUICK,
        requestId: phone.starts[0]?.requestId,
      });
      const ids = await s.read(startedTicketIds);
      expect(ids).toHaveLength(1);
      const committed = await s.read(
        serverSearch,
        present(ids[0], 'the activation')
      );
      expect(committed).toMatchObject({
        standing: 'waiting',
        ended_at: null,
        time_control: QUICK,
        stakes: 'casual',
      });
      expect(await s.read(searchOf)).toBeNull();
      await s.apply(partition, 'alice');
      const ui = await s.read(actorUi, 'alice');
      await ui.get('multiplayer-find').expect.visible();
      await ui.get('multiplayer-waiting').expect.hidden();
      expect(await s.read(searchOf)).toBeNull();
      return committed;
    } finally {
      net.releaseHttp('alice', '/api/query');
      await s.apply(restoreActorConnection, 'alice:events');
    }
  });
}

export async function prepareBob(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  present(await s.read(readSpaceLink, 'bob'), 'Bob’s shared space');
}

export async function pairWithBob(s: OpenHarness) {
  await s.apply(givenOpponentSearch, 'bob', QUICK);
  await s.apply(pairGameOpponents, 'bob', true);
  return (await s.read(storedMultiplayerSnapshot)).games;
}
