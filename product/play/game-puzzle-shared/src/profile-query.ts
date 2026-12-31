import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@platform/sync-engine-shared/queries-types';

type Row = Record<string, unknown>;

const PUZZLE_SESSION_BUNDLE_KEY = 'chess_puzzle_profile_settings_bundle';

function shouldBundlePuzzleSession(ctx: QueryCtx): boolean {
  const names = requestReadSharing.getBatchQueryNames(ctx.db);
  return (
    names !== undefined &&
    ctx.env.actorId.length > 0 &&
    names.has('chessPuzzleProfile') &&
    names.has('chessPuzzleFeedSettings')
  );
}

function puzzleSessionBundleSql(actor: string) {
  return sql<Row>`
    WITH pp AS (
      SELECT id, owner_id, rating, rating_deviation, volatility_micros,
        last_interaction_at, deleted_at
      FROM chess_puzzle_profiles
      WHERE owner_id = ${actor}
    ),
    fs AS (
      SELECT id, owner_id, config, deleted_at
      FROM chess_puzzle_feed_settings
      WHERE owner_id = ${actor}
    ),
    payload AS (
      SELECT 'profile' AS row_kind, id FROM pp
      UNION ALL
      SELECT 'settings', id FROM fs
    )
    SELECT
      payload.row_kind,
      payload.id,
      COALESCE(pp.owner_id, fs.owner_id) AS owner_id,
      COALESCE(pp.deleted_at, fs.deleted_at) AS deleted_at,
      pp.rating, pp.rating_deviation, pp.volatility_micros, pp.last_interaction_at,
      fs.config
    FROM payload
    LEFT JOIN pp ON payload.row_kind = 'profile' AND pp.id = payload.id
    LEFT JOIN fs ON payload.row_kind = 'settings' AND fs.id = payload.id
    ORDER BY payload.row_kind, payload.id
  `;
}

function readBundle(ctx: QueryCtx): Promise<readonly Row[]> {
  return requestReadSharing.shareRows(
    ctx.db,
    PUZZLE_SESSION_BUNDLE_KEY,
    `${PUZZLE_SESSION_BUNDLE_KEY}:${ctx.env.actorId}`,
    () => ctx.db.query(puzzleSessionBundleSql(ctx.env.actorId))
  );
}

function projectProfileRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'profile') continue;
    out.push({
      id: row['id'],
      owner_id: row['owner_id'],
      rating: row['rating'],
      rating_deviation: row['rating_deviation'],
      volatility_micros: row['volatility_micros'],
      last_interaction_at: row['last_interaction_at'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

function projectSettingsRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row['row_kind'] !== 'settings') continue;
    out.push({
      id: row['id'],
      owner_id: row['owner_id'],
      config: row['config'],
      deleted_at: row['deleted_at'],
    });
  }
  return out;
}

async function readChessPuzzleProfileRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundlePuzzleSession(ctx)) {
    const rows = await readBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectProfileRows(rows);
  }
  return standalone();
}

async function readChessPuzzleFeedSettingsRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  if (shouldBundlePuzzleSession(ctx)) {
    const rows = await readBundle(ctx);
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectSettingsRows(rows);
  }
  return standalone();
}

export const puzzleFeedProfileQuery = defineQuery({
  hydrates: ['chess_puzzle_profiles'],
  name: 'chessPuzzleProfile',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readChessPuzzleProfileRows(ctx, () =>
      ctx.db.query(sql`
        SELECT
          id,
          owner_id,
          rating,
          rating_deviation,
          volatility_micros,
          last_interaction_at,
          deleted_at
        FROM chess_puzzle_profiles
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { chess_puzzle_profiles: rows };
  },
});

export const puzzleFeedSettingsQuery = defineQuery({
  hydrates: ['chess_puzzle_feed_settings'],
  name: 'chessPuzzleFeedSettings',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readChessPuzzleFeedSettingsRows(ctx, () =>
      ctx.db.query(sql`
        SELECT id, owner_id, config, deleted_at
        FROM chess_puzzle_feed_settings
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { chess_puzzle_feed_settings: rows };
  },
});
