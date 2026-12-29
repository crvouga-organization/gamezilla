import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { bulk, type RawValue } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { MATCH_REWARD } from '@product/permissions-shared/matched-game-allowance';
import {
  MATCHED_GAMES_PER_REWARD,
  PERMISSION_POLICY_VERSION,
} from '@product/permissions-shared/permission-policy';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { multiplayerFixture } from './multiplayer-fixtures-core';

type StartedMatchedGames = {
  readonly count: number;
  readonly fen: string;
  readonly atMs: number;
};

function matchedGameRow(input: {
  readonly id: string;
  readonly white: string;
  readonly black: string;
  readonly fen: string;
  readonly iso: string;
}): readonly RawValue[] {
  return [
    input.id,
    input.id,
    input.white,
    input.black,
    input.fen,
    '',
    0,
    '',
    'draw',
    'agreement',
    null,
    null,
    null,
    null,
    null,
    '',
    '',
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    input.iso,
    input.iso,
    null,
  ];
}

async function insertMatchedGames(
  tx: SqlTx,
  rows: readonly (readonly RawValue[])[]
): Promise<void> {
  await runSqlChunks(rows, 20, async (chunk) => {
    await tx.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, time_control,
        white_ms, black_ms, clock_at_ms, paused_at_ms, draw_offer_by, rematch_offer_by, rematch_of,
        white_rating, black_rating, white_rating_diff, black_rating_diff, red_id, blue_id, red_ms, blue_ms,
        red_rating, blue_rating, red_rating_diff, blue_rating_diff, draw_votes, rematch_votes, setup_ready,
        created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map((row) => [
          row[0],
          row[1],
          row[2],
          row[3],
          row[4],
          row[5],
          row[6],
          row[7],
          row[8],
          row[9],
          row[10],
          row[11],
          row[12],
          row[13],
          row[14],
          row[15],
          row[16],
          row[17],
          row[18],
          row[19],
          row[20],
          row[21],
          row[22],
          row[23],
          row[24],
          row[25],
          row[26],
          row[27],
          row[28],
          row[29],
          row[30],
          row[31],
          row[32],
          row[33],
          row[34],
          row[35],
        ])
      )}`);
  });
}

const MAX_STARTED_MATCHED_GAMES = 10_000;

export const givenStartedMatchedGames = scenarioAction({
  name: 'givenStartedMatchedGames',
  act: (s, actor: string, started: StartedMatchedGames) =>
    multiplayerFixture(s, actor, async (tx, env) => {
      assert.nonNegativeInteger(
        started.count,
        'started matched games count must be a non-negative integer'
      );
      assert.inRange(
        started.count,
        0,
        MAX_STARTED_MATCHED_GAMES,
        'started matched games count must be within fixture bounds'
      );
      const iso = new Date(started.atMs).toISOString();
      const rows = Array.from({ length: started.count }, (_, index) => {
        const id = env.createId();
        const opponent = `stand-in-${String(index)}`;
        const [white, black] =
          index % 2 === 0 ? [opponent, env.actorId] : [env.actorId, opponent];
        return matchedGameRow({
          id,
          white,
          black,
          fen: started.fen,
          iso,
        });
      });
      await insertMatchedGames(tx, rows);
      return [env.actorId];
    }),
});

const DAY_MS = 86_400_000;

export function startOfToday(s: {
  readonly harness: { readonly clock: { now(): number } };
}): number {
  return Math.floor(s.harness.clock.now() / DAY_MS) * DAY_MS;
}

export const givenAdReward = scenarioAction({
  name: 'givenAdReward',
  act: (s, actor: string, atMs: number) =>
    multiplayerFixture(s, actor, async (tx, env) => {
      const iso = new Date(atMs).toISOString();
      const id = env.createId();
      await tx.run(sql`INSERT INTO permissions_quota_ledger
        (id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at)
        VALUES (${id}, ${env.actorId}, ${MATCH_REWARD}, ${MATCHED_GAMES_PER_REWARD}, ${id}, ${iso}, ${PERMISSION_POLICY_VERSION}, ${iso}, ${iso})`);
      return [env.actorId];
    }),
});
