import { expect, test } from 'bun:test';
import { findOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-opponent-mutation';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { MULTISEAT_GAMES } from './multiseat-fixture';

const billing = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

type Statement = { readonly text: string; readonly wave: number };

async function findInWaves() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    ...PROFILE_TABLES,
    billing,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  try {
    await reconcileOutbox(db);
    const env = {
      ...mutationEnvFor('free account', CASE_NOW_MS),
      turnGames: MULTISEAT_GAMES,
    };
    await db.run(
      sql`INSERT INTO spaces (id, host_id, host_member_id) VALUES ('space', ${env.actorId}, ${env.actorId})`
    );
    const statements: Statement[] = [];
    let inFlight = 0;
    let wave = 0;
    const record = async <T>(text: string, run: () => Promise<T>) => {
      if (inFlight === 0) wave += 1;
      inFlight += 1;
      statements.push({ text: text.replace(/\s+/g, ' ').trim(), wave });
      try {
        await new Promise((resolve) => setImmediate(resolve));
        return await run();
      } finally {
        inFlight -= 1;
      }
    };
    await db.transaction(async (tx) =>
      findOpponentMutation.run(
        {
          env,
          tx: {
            query: (query) => record(query.sql, () => tx.query(query)),
            run: (query) => record(query.sql, () => tx.run(query)),
          },
        },
        {
          spaceId: 'space',
          requestId: 'find',
          timeControl: 'four-seat-reference/5+0',
        }
      )
    );
    const waveOf = (fragment: string) =>
      statements.find((statement) => statement.text.includes(fragment))?.wave;
    return { waveOf, waves: wave };
  } finally {
    await db.disconnect();
  }
}

test('a search reads its permission, waiting and space checks and live games in one round trip', async () => {
  const found = await findInWaves();
  const first = found.waveOf('FROM client_config');
  expect(first).toBeDefined();
  expect(found.waveOf('FROM chess_opponent_searches')).toBe(first);
  expect(found.waveOf('FROM spaces AS s')).toBe(first);
  expect(found.waveOf("outcome = 'ongoing'")).toBe(first);
});

test('a search needs no more than thirteen round trips', async () => {
  expect((await findInWaves()).waves).toBeLessThanOrEqual(13);
});
