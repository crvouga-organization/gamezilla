import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';
import { bundledIdPattern } from './bundled-content';
import {
  draftColumns,
  extractPrefixedRows,
  revisionColumns,
} from './content-document-query';
import { CONTENT_PAGE_SIZE, contentIds } from './content-query-scope';
import { contentId } from './content-types';
import { savedStars } from './puzzle-stars';

const ATTEMPT_PROJECTION = sql`a.id AS a_id,a.created_at AS a_created_at,a.updated_at AS a_updated_at,a.deleted_at AS a_deleted_at,a.owner_id AS a_owner_id,a.puzzle_id AS a_puzzle_id,a.source_id AS a_source_id,a.game_id AS a_game_id,a.mode AS a_mode,a.pack_revision_id AS a_pack_revision_id,a.current_position_id AS a_current_position_id,a.activity_order AS a_activity_order,a.rules_version AS a_rules_version,q.id AS q_id,q.created_at AS q_created_at,q.updated_at AS q_updated_at,q.deleted_at AS q_deleted_at,q.owner_id AS q_owner_id,q.attempt_id AS q_attempt_id,q.parent_id AS q_parent_id,q.history AS q_history,q.conflicted AS q_conflicted,c.id AS c_id,c.created_at AS c_created_at,c.updated_at AS c_updated_at,c.deleted_at AS c_deleted_at,c.owner_id AS c_owner_id,c.puzzle_id AS c_puzzle_id,c.puzzle_revision_id AS c_puzzle_revision_id,c.attempt_id AS c_attempt_id,c.position_id AS c_position_id,c.statistics AS c_statistics,${revisionColumns},${draftColumns}`;

type AttemptDetailIds = {
  readonly positions: readonly string[];
  readonly editions: readonly string[];
  readonly revisions: readonly string[];
  readonly drafts: readonly string[];
};

function attemptDetailIds(attempts: readonly QueryRow[]): AttemptDetailIds {
  const editions = attempts.flatMap((row) =>
    row['mode'] === 'ordinary' ? [String(row['source_id'])] : []
  );
  const packs = attempts.flatMap((row) =>
    typeof row['pack_revision_id'] === 'string' ? [row['pack_revision_id']] : []
  );
  return {
    positions: attempts.map((row) => String(row['current_position_id'])),
    editions,
    revisions: [...editions, ...packs],
    drafts: attempts.flatMap((row) =>
      row['mode'] === 'playtest' ? [String(row['source_id'])] : []
    ),
  };
}

function compareNullableDesc<T>(
  a: T | null,
  b: T | null,
  compare: (left: T, right: T) => number
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return compare(b, a);
}

function nullableNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function nullableTimestampKey(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function compareAttemptRecency(a: QueryRow, b: QueryRow): number {
  const byOrder = compareNullableDesc(
    nullableNumber(a['activity_order']),
    nullableNumber(b['activity_order']),
    (left, right) => left - right
  );
  if (byOrder !== 0) return byOrder;
  const byUpdated = compareNullableDesc(
    nullableTimestampKey(a['updated_at']),
    nullableTimestampKey(b['updated_at']),
    (left, right) => (left < right ? -1 : left > right ? 1 : 0)
  );
  if (byUpdated !== 0) return byUpdated;
  const ia = String(a['id'] ?? '');
  const ib = String(b['id'] ?? '');
  return ia < ib ? 1 : ia > ib ? -1 : 0;
}

function splitAttemptBundleRows(rows: readonly QueryRow[]) {
  return {
    puzzle_content_attempts: extractPrefixedRows(rows, 'a_').sort(
      compareAttemptRecency
    ),
    puzzle_content_positions: extractPrefixedRows(rows, 'q_'),
    puzzle_content_completions: extractPrefixedRows(rows, 'c_'),
    puzzle_content_revisions: extractPrefixedRows(rows, 'r_'),
    puzzle_content_drafts: extractPrefixedRows(rows, 'f_'),
  };
}

const MISSING_RELATION = /no such table|relation "[^"]+" does not exist/;

async function readAttemptDetails(
  ctx: QueryCtx,
  actor: string,
  ids: AttemptDetailIds
) {
  const [positions, completions, revisions, drafts] = await Promise.all([
    ids.positions.length === 0
      ? Promise.resolve([])
      : ctx.db.query(
          sql`SELECT * FROM puzzle_content_positions WHERE owner_id = ${actor} AND id IN (${contentIds(ids.positions)}) ORDER BY id`
        ),
    ids.editions.length === 0
      ? Promise.resolve([])
      : ctx.db.query(
          sql`SELECT * FROM puzzle_content_completions WHERE owner_id = ${actor} AND puzzle_revision_id IN (${contentIds(ids.editions)}) ORDER BY id`
        ),
    ids.revisions.length === 0
      ? Promise.resolve([])
      : ctx.db.query(
          sql`SELECT * FROM puzzle_content_revisions WHERE id IN (${contentIds(ids.revisions)}) ORDER BY id`
        ),
    ids.drafts.length === 0
      ? Promise.resolve([])
      : ctx.db.query(
          sql`SELECT * FROM puzzle_content_drafts WHERE owner_id = ${actor} AND id IN (${contentIds(ids.drafts)}) ORDER BY id`
        ),
  ]);
  return { positions, completions, revisions, drafts };
}

function attemptBundleDetailCtes(actor: string) {
  return sql`q AS (SELECT * FROM puzzle_content_positions WHERE owner_id=${actor} AND id IN (SELECT current_position_id FROM a WHERE current_position_id IS NOT NULL)),c AS (SELECT * FROM puzzle_content_completions WHERE owner_id=${actor} AND puzzle_revision_id IN (SELECT source_id FROM a WHERE mode='ordinary')),r AS (SELECT * FROM puzzle_content_revisions WHERE id IN (SELECT source_id FROM a WHERE mode='ordinary' UNION SELECT pack_revision_id FROM a WHERE pack_revision_id IS NOT NULL)),f AS (SELECT * FROM puzzle_content_drafts WHERE owner_id=${actor} AND id IN (SELECT source_id FROM a WHERE mode='playtest')),m AS (SELECT id FROM a UNION SELECT id FROM q UNION SELECT id FROM c UNION SELECT id FROM r UNION SELECT id FROM f),mc AS (SELECT m.id,${ATTEMPT_PROJECTION} FROM m LEFT JOIN a ON a.id=m.id LEFT JOIN q ON q.id=m.id LEFT JOIN c ON c.id=m.id LEFT JOIN r ON r.id=m.id LEFT JOIN f ON f.id=m.id) SELECT * FROM mc ORDER BY id`;
}

async function runAttemptBundleOrFallback(
  ctx: QueryCtx,
  actor: string,
  bundleQuery: Sql<unknown>,
  fallback: { readonly sql: Sql<unknown>; readonly limit?: number }
) {
  try {
    return splitAttemptBundleRows(await ctx.db.query(sql`${bundleQuery}`));
  } catch (error) {
    if (!MISSING_RELATION.test(String(error))) throw error;
    const rawAttempts = await ctx.db.query(sql`${fallback.sql}`);
    const attempts =
      fallback.limit === undefined
        ? rawAttempts
        : rawAttempts.slice(0, fallback.limit);
    const read = await readAttemptDetails(
      ctx,
      actor,
      attemptDetailIds(attempts)
    );
    return {
      puzzle_content_attempts: attempts,
      puzzle_content_positions: read.positions,
      puzzle_content_completions: read.completions,
      puzzle_content_revisions: read.revisions,
      puzzle_content_drafts: read.drafts,
    };
  }
}

export const contentAttemptParams = z
  .object({
    gameId: contentId,
    beforeOrder: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .default(Number.MAX_SAFE_INTEGER),
    beforeAt: z.string().max(40).default('9999-12-31T23:59:59.999Z'),
    beforeId: z.string().max(160).default(''),
    attemptId: contentId.optional(),
    sourceId: contentId.optional(),
    packRevisionId: contentId.optional(),
    unfinishedOnly: z.boolean().default(false),
  })
  .strict();

type AttemptParams = z.infer<typeof contentAttemptParams>;

const FIRST_PAGE = {
  beforeOrder: Number.MAX_SAFE_INTEGER,
  beforeAt: '9999-12-31T23:59:59.999Z',
  beforeId: '',
} as const;

function olderThan(cursor: Pick<AttemptParams, keyof typeof FIRST_PAGE>) {
  return sql`(activity_order < ${cursor.beforeOrder} OR (activity_order = ${cursor.beforeOrder} AND (updated_at < ${cursor.beforeAt} OR (updated_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))))`;
}

function unfinishedBy(actor: string) {
  return sql`NOT EXISTS (SELECT c.id FROM puzzle_content_completions c WHERE c.owner_id = ${actor} AND c.puzzle_revision_id = puzzle_content_attempts.source_id)`;
}

const ATTEMPT_ORDER = sql`ORDER BY activity_order DESC NULLS LAST,updated_at DESC NULLS LAST,id DESC`;

async function attemptsOwned(ctx: QueryCtx, params: AttemptParams) {
  const actor = ctx.env.actorId;
  const selected =
    params.attemptId === undefined
      ? olderThan(params)
      : sql`id = ${params.attemptId}`;
  const source =
    params.sourceId === undefined
      ? sql`1 = 1`
      : sql`source_id = ${params.sourceId}`;
  const pack =
    params.packRevisionId === undefined
      ? sql`1 = 1`
      : sql`pack_revision_id = ${params.packRevisionId}`;
  const unfinished = params.unfinishedOnly ? unfinishedBy(actor) : sql`1 = 1`;
  const base = sql`SELECT * FROM puzzle_content_attempts WHERE owner_id=${actor} AND game_id=${params.gameId} AND ${selected} AND ${source} AND ${pack} AND ${unfinished} ${ATTEMPT_ORDER}`;
  return runAttemptBundleOrFallback(
    ctx,
    actor,
    sql`WITH a AS (${base} LIMIT 32),${attemptBundleDetailCtes(actor)}`,
    { sql: base, limit: CONTENT_PAGE_SIZE }
  );
}

type PackAttemptParams = AttemptParams & {
  readonly packRevisionId: string;
  readonly attemptId: undefined;
  readonly sourceId: undefined;
};

function isUnfinishedPackRead(
  params: AttemptParams
): params is PackAttemptParams {
  return (
    params.packRevisionId !== undefined &&
    params.attemptId === undefined &&
    params.sourceId === undefined &&
    params.unfinishedOnly &&
    params.beforeOrder === FIRST_PAGE.beforeOrder &&
    params.beforeAt === FIRST_PAGE.beforeAt &&
    params.beforeId === FIRST_PAGE.beforeId
  );
}

function within(
  rows: readonly QueryRow[],
  column: string,
  ids: readonly string[]
) {
  const wanted = new Set(ids);
  return rows.filter((row) => wanted.has(String(row[column])));
}

function sliceAttemptDetailsForPack(
  read: ReturnType<typeof splitAttemptBundleRows>,
  own: readonly QueryRow[]
) {
  const ids = attemptDetailIds(own);
  return {
    puzzle_content_attempts: own,
    puzzle_content_positions: within(
      read.puzzle_content_positions,
      'id',
      ids.positions
    ),
    puzzle_content_completions: within(
      read.puzzle_content_completions,
      'puzzle_revision_id',
      ids.editions
    ),
    puzzle_content_revisions: within(
      read.puzzle_content_revisions,
      'id',
      ids.revisions
    ),
    puzzle_content_drafts: within(read.puzzle_content_drafts, 'id', ids.drafts),
  };
}

async function unfinishedPackAttempts(
  ctx: QueryCtx,
  requests: readonly PackAttemptParams[]
) {
  const actor = ctx.env.actorId;
  const games = [...new Set(requests.map((request) => request.gameId))];
  const packs = [...new Set(requests.map((request) => request.packRevisionId))];
  const base = sql`SELECT * FROM puzzle_content_attempts WHERE owner_id=${actor} AND game_id IN (${contentIds(games)}) AND ${olderThan(FIRST_PAGE)} AND pack_revision_id IN (${contentIds(packs)}) AND ${unfinishedBy(actor)} ${ATTEMPT_ORDER}`;
  const read = await runAttemptBundleOrFallback(
    ctx,
    actor,
    sql`WITH a AS (${base}),${attemptBundleDetailCtes(actor)}`,
    { sql: base }
  );
  return requests.map((request) =>
    sliceAttemptDetailsForPack(
      read,
      read.puzzle_content_attempts
        .filter(
          (row) =>
            row['game_id'] === request.gameId &&
            row['pack_revision_id'] === request.packRevisionId
        )
        .slice(0, CONTENT_PAGE_SIZE)
    )
  );
}

async function attemptsOwnedMany(
  ctx: QueryCtx,
  requests: readonly AttemptParams[]
) {
  const packReads = requests.filter(isUnfinishedPackRead);
  const together =
    packReads.length === 0 ? [] : await unfinishedPackAttempts(ctx, packReads);
  let next = 0;
  return Promise.all(
    requests.map(async (request) => {
      if (!isUnfinishedPackRead(request)) return attemptsOwned(ctx, request);
      const answer = together[next++];
      assert.defined(answer, 'pack attempts read answered nothing');
      return answer;
    })
  );
}

export const puzzleContentAttemptsOwned = defineQuery({
  name: 'puzzleContentAttemptsOwned',
  params: contentAttemptParams,
  sampleParams: {
    gameId: 'game',
    beforeOrder: Number.MAX_SAFE_INTEGER,
    beforeAt: '9999-12-31T23:59:59.999Z',
    beforeId: '',
    unfinishedOnly: false,
  },
  limit: CONTENT_PAGE_SIZE * 5,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  runMany: attemptsOwnedMany,
  run: attemptsOwned,
});

export const puzzleContentPositionsOwned = defineQuery({
  name: 'puzzleContentPositionsOwned',
  params: z
    .object({ attemptId: contentId, afterId: z.string().max(160).default('') })
    .strict(),
  sampleParams: { attemptId: 'attempt', afterId: '' },
  limit: CONTENT_PAGE_SIZE,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  async run(ctx, { attemptId, afterId }) {
    return {
      puzzle_content_positions: (
        await ctx.db.query(sql`
      SELECT * FROM puzzle_content_positions WHERE owner_id = ${ctx.env.actorId}
        AND attempt_id = ${attemptId} AND id > ${afterId} ORDER BY id
    `)
      ).slice(0, CONTENT_PAGE_SIZE),
    };
  },
});

export const puzzleContentCompletionsOwned = defineQuery({
  name: 'puzzleContentCompletionsOwned',
  params: z
    .object({ revisionIds: z.array(contentId).min(1).max(CONTENT_PAGE_SIZE) })
    .strict(),
  sampleParams: { revisionIds: ['edition'] },
  limit: CONTENT_PAGE_SIZE,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  async run(ctx, { revisionIds }) {
    return {
      puzzle_content_completions: await ctx.db.query(
        sql`SELECT * FROM puzzle_content_completions WHERE owner_id = ${ctx.env.actorId} AND puzzle_revision_id IN (${contentIds(revisionIds)}) ORDER BY id`
      ),
    };
  },
});

export const PACK_PROGRESS_LIMIT = DEFAULT_QUERY_LIMIT * 2;

export const puzzleContentPackProgress = defineQuery({
  name: 'puzzleContentPackProgress',
  params: z.object({ gameId: contentId }).strict(),
  sampleParams: { gameId: 'game' },
  limit: PACK_PROGRESS_LIMIT,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  async run(ctx, { gameId }) {
    const actor = ctx.env.actorId;
    const bundled = bundledIdPattern(gameId);
    const [boards, completions] = await Promise.all([
      ctx.db.query(sql`
        SELECT puzzle_content_attempts.* FROM puzzle_content_attempts
        INNER JOIN (
          SELECT id AS attempt_id, ROW_NUMBER() OVER (
            PARTITION BY pack_revision_id, source_id
            ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
          ) AS recency
          FROM puzzle_content_attempts
          WHERE owner_id = ${actor} AND game_id = ${gameId}
            AND pack_revision_id LIKE ${bundled} AND mode = 'ordinary'
        ) AS ranked ON ranked.attempt_id = puzzle_content_attempts.id
        WHERE CAST(ranked.recency AS BIGINT) = 1 OR ${unfinishedBy(actor)}
        ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
      `),
      ctx.db.query(
        sql`SELECT * FROM puzzle_content_completions WHERE owner_id = ${actor} AND puzzle_revision_id LIKE ${bundled} ORDER BY id`
      ),
    ]);
    const credits = new Map(
      completions.map((row) => [row['puzzle_revision_id'], row])
    );
    const attempts: QueryRow[] = [];
    const positions: string[] = [];
    const revisions = new Set<string>();
    for (const row of boards) {
      const credit = credits.get(row['source_id']);
      if (credit && savedStars(String(credit['statistics'])) === undefined)
        continue;
      attempts.push(row);
      positions.push(String(row['current_position_id']));
      if (!credit) {
        revisions.add(String(row['source_id']));
        revisions.add(String(row['pack_revision_id']));
      }
    }
    const read = await readAttemptDetails(ctx, actor, {
      positions,
      revisions: [...revisions],
      editions: [],
      drafts: [],
    });
    return {
      puzzle_content_completions: completions,
      puzzle_content_attempts: attempts,
      puzzle_content_positions: read.positions,
      puzzle_content_revisions: read.revisions,
      puzzle_content_drafts: read.drafts,
    };
  },
});
