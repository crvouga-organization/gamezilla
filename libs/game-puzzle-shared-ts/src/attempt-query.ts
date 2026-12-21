import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import sql, { type SqlFragment } from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';
import { bundledIdPattern } from './bundled-content';
import {
  DRAFT_COLUMNS,
  draftColumns,
  REVISION_COLUMNS,
  revisionColumns,
} from './content-document-query';
import { CONTENT_PAGE_SIZE, contentIds } from './content-query-scope';
import { contentId } from './content-types';
import { savedStars } from './puzzle-stars';

const ATTEMPT_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'owner_id',
  'puzzle_id',
  'source_id',
  'game_id',
  'mode',
  'pack_revision_id',
  'current_position_id',
  'activity_order',
  'rules_version',
] as const;

const POSITION_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'owner_id',
  'attempt_id',
  'parent_id',
  'history',
  'conflicted',
] as const;

const COMPLETION_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'owner_id',
  'puzzle_id',
  'puzzle_revision_id',
  'attempt_id',
  'position_id',
  'statistics',
] as const;

const attemptColumns = sql`
  attempts.id AS attempts_id,
  attempts.created_at AS attempts_created_at,
  attempts.updated_at AS attempts_updated_at,
  attempts.deleted_at AS attempts_deleted_at,
  attempts.owner_id AS attempts_owner_id,
  attempts.puzzle_id AS attempts_puzzle_id,
  attempts.source_id AS attempts_source_id,
  attempts.game_id AS attempts_game_id,
  attempts.mode AS attempts_mode,
  attempts.pack_revision_id AS attempts_pack_revision_id,
  attempts.current_position_id AS attempts_current_position_id,
  attempts.activity_order AS attempts_activity_order,
  attempts.rules_version AS attempts_rules_version
`;

const positionColumns = sql`
  positions.id AS positions_id,
  positions.created_at AS positions_created_at,
  positions.updated_at AS positions_updated_at,
  positions.deleted_at AS positions_deleted_at,
  positions.owner_id AS positions_owner_id,
  positions.attempt_id AS positions_attempt_id,
  positions.parent_id AS positions_parent_id,
  positions.history AS positions_history,
  positions.conflicted AS positions_conflicted
`;

const completionColumns = sql`
  completions.id AS completions_id,
  completions.created_at AS completions_created_at,
  completions.updated_at AS completions_updated_at,
  completions.deleted_at AS completions_deleted_at,
  completions.owner_id AS completions_owner_id,
  completions.puzzle_id AS completions_puzzle_id,
  completions.puzzle_revision_id AS completions_puzzle_revision_id,
  completions.attempt_id AS completions_attempt_id,
  completions.position_id AS completions_position_id,
  completions.statistics AS completions_statistics
`;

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

function projectPrefixedRows(
  rows: readonly QueryRow[],
  alias: string,
  columns: readonly string[]
): QueryRow[] {
  return rows.flatMap((row) =>
    typeof row[`${alias}_id`] === 'string'
      ? [
          Object.fromEntries(
            columns.map((column) => [column, row[`${alias}_${column}`]])
          ),
        ]
      : []
  );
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
  const orderedAttempts = projectPrefixedRows(
    rows,
    'attempts',
    ATTEMPT_COLUMNS
  ).sort(compareAttemptRecency);
  return {
    puzzle_content_attempts: orderedAttempts,
    puzzle_content_positions: projectPrefixedRows(
      rows,
      'positions',
      POSITION_COLUMNS
    ),
    puzzle_content_completions: projectPrefixedRows(
      rows,
      'completions',
      COMPLETION_COLUMNS
    ),
    puzzle_content_revisions: projectPrefixedRows(
      rows,
      'revisions',
      REVISION_COLUMNS
    ),
    puzzle_content_drafts: projectPrefixedRows(rows, 'drafts', DRAFT_COLUMNS),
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
  return sql`
    positions AS (
      SELECT * FROM puzzle_content_positions
      WHERE owner_id = ${actor}
        AND id IN (SELECT current_position_id FROM attempts WHERE current_position_id IS NOT NULL)
    ), completions AS (
      SELECT * FROM puzzle_content_completions
      WHERE owner_id = ${actor}
        AND puzzle_revision_id IN (SELECT source_id FROM attempts WHERE mode = 'ordinary')
    ), revisions AS (
      SELECT * FROM puzzle_content_revisions
      WHERE id IN (
        SELECT source_id FROM attempts WHERE mode = 'ordinary'
        UNION
        SELECT pack_revision_id FROM attempts WHERE pack_revision_id IS NOT NULL
      )
    ), drafts AS (
      SELECT * FROM puzzle_content_drafts
      WHERE owner_id = ${actor}
        AND id IN (SELECT source_id FROM attempts WHERE mode = 'playtest')
    ), matching_ids AS (
      SELECT id FROM attempts
      UNION SELECT id FROM positions
      UNION SELECT id FROM completions
      UNION SELECT id FROM revisions
      UNION SELECT id FROM drafts
    ), matching_content AS (
      SELECT matching_ids.id, ${attemptColumns}, ${positionColumns}, ${completionColumns}, ${revisionColumns}, ${draftColumns}
      FROM matching_ids
      LEFT JOIN attempts ON attempts.id = matching_ids.id
      LEFT JOIN positions ON positions.id = matching_ids.id
      LEFT JOIN completions ON completions.id = matching_ids.id
      LEFT JOIN revisions ON revisions.id = matching_ids.id
      LEFT JOIN drafts ON drafts.id = matching_ids.id
    )
    SELECT * FROM matching_content ORDER BY id
  `;
}

async function runAttemptBundleOrFallback(
  ctx: QueryCtx,
  actor: string,
  bundleQuery: SqlFragment,
  fallback: {
    readonly sql: SqlFragment;
    readonly limit?: number;
  }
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
  return runAttemptBundleOrFallback(
    ctx,
    actor,
    sql`
      WITH attempts AS (
        SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id,
          source_id, game_id, mode, pack_revision_id, current_position_id,
          activity_order, rules_version
        FROM puzzle_content_attempts
        WHERE owner_id = ${actor} AND game_id = ${params.gameId}
          AND ${selected} AND ${source} AND ${pack} AND ${unfinished}
        ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
        LIMIT 32
      ), ${attemptBundleDetailCtes(actor)}
    `,
    {
      sql: sql`
        SELECT * FROM puzzle_content_attempts WHERE owner_id = ${actor} AND game_id = ${params.gameId}
          AND ${selected} AND ${source} AND ${pack} AND ${unfinished} ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
      `,
      limit: CONTENT_PAGE_SIZE,
    }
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
  const read = await runAttemptBundleOrFallback(
    ctx,
    actor,
    sql`
      WITH attempts AS (
        SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id,
          source_id, game_id, mode, pack_revision_id, current_position_id,
          activity_order, rules_version
        FROM puzzle_content_attempts
        WHERE owner_id = ${actor} AND game_id IN (${contentIds(games)})
          AND ${olderThan(FIRST_PAGE)} AND pack_revision_id IN (${contentIds(packs)}) AND ${unfinishedBy(actor)}
        ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
      ), ${attemptBundleDetailCtes(actor)}
    `,
    {
      sql: sql`
        SELECT * FROM puzzle_content_attempts WHERE owner_id = ${actor} AND game_id IN (${contentIds(games)})
          AND ${olderThan(FIRST_PAGE)} AND pack_revision_id IN (${contentIds(packs)}) AND ${unfinishedBy(actor)}
        ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
      `,
    }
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
