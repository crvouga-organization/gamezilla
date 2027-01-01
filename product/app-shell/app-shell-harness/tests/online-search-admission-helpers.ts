import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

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
