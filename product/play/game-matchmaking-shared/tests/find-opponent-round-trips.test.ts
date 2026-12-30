import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import sql from '@platform/sql-shared/sql';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MULTIPLAYER_GAME_COLUMNS } from '@product/game-matchmaking-shared/game-state';
import { MultiplayerGameChanged } from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import * as z from 'zod';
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

function roundTrips() {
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
  const waveOf = (fragment: string) =>
    statements.find((statement) => statement.text.includes(fragment))?.wave;
  return { record, stats: () => ({ waveOf, waves: wave }) };
}

function openSearchDatabase() {
  return openConformanceDb([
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
}

async function findInWaves(rematch = false) {
  const db = await openSearchDatabase();
  try {
    await reconcileOutbox(db);
    const env = {
      ...mutationEnvFor('account without a subscription', CASE_NOW_MS),
      turnGames: MULTISEAT_GAMES,
    };
    await db.run(
      sql`INSERT INTO spaces (id, host_id, host_member_id) VALUES ('space', ${env.actorId}, ${env.actorId})`
    );
    if (rematch) {
      await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, rematch_offer_by, created_at)
      VALUES ('drawn', 'opponent', ${env.actorId}, 'position', 'e4 e5', 2, 'white', 'draw', 'agreement', 'opponent', '1970-01-01T00:00:00.000Z')`);
      await db.run(sql`INSERT INTO chess_multiplayer_players
      (id, owner_id, game_id) VALUES ('seat', ${env.actorId}, 'drawn')`);
    }
    const { record, stats } = roundTrips();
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
    const games = await db.query(
      sql<{
        payload: string;
      }>`SELECT payload FROM outbox_events WHERE type = ${MultiplayerGameChanged.type}`
    );
    return {
      ...stats(),
      publications: games.map((row) =>
        z.record(z.string(), z.unknown()).parse(JSON.parse(row.payload))
      ),
    };
  } finally {
    await db.disconnect();
  }
}

test('a search reads its permission, waiting, space, live games and rating checks in one round trip', async () => {
  const found = await findInWaves();
  const first = found.waveOf('FROM client_config');
  expect(first).toBeDefined();
  expect(found.waveOf('FROM chess_opponent_searches')).toBe(first);
  expect(found.waveOf('FROM spaces AS s')).toBe(first);
  expect(found.waveOf("outcome = 'ongoing'")).toBe(first);
  expect(found.waveOf('FROM chess_multiplayer_ratings')).toBe(first);
});

test('a search needs no more than five round trips and skips reading back the newly inserted waiting row', async () => {
  const found = await findInWaves();
  expect(found.waves).toBeLessThanOrEqual(5);
  expect(found.waveOf('FROM matchmaking_waiting')).toBeUndefined();
});

test('searching again publishes the cleared rematch offer as a later state of the finished game', async () => {
  const { publications } = await findInWaves(true);
  const first = publications[0];
  if (!first) throw new Error('Missing rematch publication');
  expect(Object.keys(first).sort()).toEqual(
    [...MULTIPLAYER_GAME_COLUMNS].sort()
  );
  expect(publications).toMatchObject([
    {
      id: 'drawn',
      revision: 3,
      outcome: 'draw',
      rematch_offer_by: '',
      rematch_votes: null,
    },
  ]);
});
