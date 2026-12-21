import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';
import {
  type AttemptBundle,
  attemptsOwnedBundleSql,
  isMissingRelationError,
  packProgressBundleSql,
  splitCombinedAttemptRows,
  unfinishedPackAttemptsBundleSql,
} from './attempt-bundle-sql';
import { bundledIdPattern } from './bundled-content';
import { CONTENT_PAGE_SIZE, contentIds } from './content-query-scope';
import { contentId } from './content-types';
import { savedStars } from './puzzle-stars';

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

async function loadAttemptDetails(
  ctx: QueryCtx,
  actor: string,
  attempts: readonly QueryRow[]
): Promise<AttemptBundle> {
  const read = await readAttemptDetails(ctx, actor, attemptDetailIds(attempts));
  return {
    puzzle_content_attempts: [...attempts],
    puzzle_content_positions: read.positions,
    puzzle_content_completions: read.completions,
    puzzle_content_revisions: read.revisions,
    puzzle_content_drafts: read.drafts,
  };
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

const ATTEMPTS_OWNED_LIMIT = CONTENT_PAGE_SIZE * 5;

function attemptPredicates(actor: string, params: AttemptParams) {
  return {
    selected:
      params.attemptId === undefined
        ? olderThan(params)
        : sql`id = ${params.attemptId}`,
    source:
      params.sourceId === undefined
        ? sql`1 = 1`
        : sql`source_id = ${params.sourceId}`,
    pack:
      params.packRevisionId === undefined
        ? sql`1 = 1`
        : sql`pack_revision_id = ${params.packRevisionId}`,
    unfinished: params.unfinishedOnly ? unfinishedBy(actor) : sql`1 = 1`,
  };
}

async function attemptsOwnedFallback(
  ctx: QueryCtx,
  params: AttemptParams,
  predicates: ReturnType<typeof attemptPredicates>
): Promise<AttemptBundle> {
  const actor = ctx.env.actorId;
  const attempts = (
    await ctx.db.query(sql`
      SELECT * FROM puzzle_content_attempts WHERE owner_id = ${actor} AND game_id = ${params.gameId}
        AND ${predicates.selected} AND ${predicates.source} AND ${predicates.pack} AND ${predicates.unfinished}
        ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
    `)
  ).slice(0, CONTENT_PAGE_SIZE);
  return loadAttemptDetails(ctx, actor, attempts);
}

async function attemptsOwned(ctx: QueryCtx, params: AttemptParams) {
  const actor = ctx.env.actorId;
  const predicates = attemptPredicates(actor, params);
  try {
    const combined = await ctx.db.query(
      attemptsOwnedBundleSql({ actor, gameId: params.gameId, ...predicates })
    );
    if (combined.length <= ATTEMPTS_OWNED_LIMIT) {
      return splitCombinedAttemptRows(combined);
    }
  } catch (error) {
    if (!isMissingRelationError(error)) throw error;
  }
  return attemptsOwnedFallback(ctx, params, predicates);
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

function slicePackBundleForRequests(
  requests: readonly PackAttemptParams[],
  bundle: AttemptBundle
): AttemptBundle[] {
  return requests.map((request) => {
    const own = bundle.puzzle_content_attempts
      .filter(
        (row) =>
          row['game_id'] === request.gameId &&
          row['pack_revision_id'] === request.packRevisionId
      )
      .slice(0, CONTENT_PAGE_SIZE);
    const ids = attemptDetailIds(own);
    return {
      puzzle_content_attempts: own,
      puzzle_content_positions: within(
        bundle.puzzle_content_positions,
        'id',
        ids.positions
      ),
      puzzle_content_completions: within(
        bundle.puzzle_content_completions,
        'puzzle_revision_id',
        ids.editions
      ),
      puzzle_content_revisions: within(
        bundle.puzzle_content_revisions,
        'id',
        ids.revisions
      ),
      puzzle_content_drafts: within(
        bundle.puzzle_content_drafts,
        'id',
        ids.drafts
      ),
    };
  });
}

async function unfinishedPackAttemptsFallback(
  ctx: QueryCtx,
  requests: readonly PackAttemptParams[],
  games: readonly string[],
  packs: readonly string[]
): Promise<AttemptBundle[]> {
  const actor = ctx.env.actorId;
  const found = await ctx.db.query(sql`
    SELECT * FROM puzzle_content_attempts WHERE owner_id = ${actor} AND game_id IN (${contentIds(games)})
      AND ${olderThan(FIRST_PAGE)} AND pack_revision_id IN (${contentIds(packs)}) AND ${unfinishedBy(actor)}
      ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
  `);
  const attempts = requests.map((request) =>
    found
      .filter(
        (row) =>
          row['game_id'] === request.gameId &&
          row['pack_revision_id'] === request.packRevisionId
      )
      .slice(0, CONTENT_PAGE_SIZE)
  );
  const read = await readAttemptDetails(
    ctx,
    actor,
    attemptDetailIds([...new Set(attempts.flat())])
  );
  return slicePackBundleForRequests(requests, {
    puzzle_content_attempts: [...new Set(attempts.flat())],
    puzzle_content_positions: read.positions,
    puzzle_content_completions: read.completions,
    puzzle_content_revisions: read.revisions,
    puzzle_content_drafts: read.drafts,
  });
}

async function unfinishedPackAttempts(
  ctx: QueryCtx,
  requests: readonly PackAttemptParams[]
) {
  const actor = ctx.env.actorId;
  const games = [...new Set(requests.map((request) => request.gameId))];
  const packs = [...new Set(requests.map((request) => request.packRevisionId))];
  const combinedLimit = ATTEMPTS_OWNED_LIMIT * requests.length;
  try {
    const combined = await ctx.db.query(
      unfinishedPackAttemptsBundleSql({
        actor,
        games: contentIds(games),
        older: olderThan(FIRST_PAGE),
        packs: contentIds(packs),
        unfinished: unfinishedBy(actor),
      })
    );
    if (combined.length <= combinedLimit) {
      return slicePackBundleForRequests(
        requests,
        splitCombinedAttemptRows(combined)
      );
    }
  } catch (error) {
    if (!isMissingRelationError(error)) throw error;
  }
  return unfinishedPackAttemptsFallback(ctx, requests, games, packs);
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
  limit: ATTEMPTS_OWNED_LIMIT,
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

function filterPackProgress(
  boards: readonly QueryRow[],
  completions: readonly QueryRow[]
) {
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
  return { attempts, positions, revisions: [...revisions] };
}

async function packProgressFallback(
  ctx: QueryCtx,
  actor: string,
  gameId: string,
  bundled: string
): Promise<AttemptBundle> {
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
  const filtered = filterPackProgress(boards, completions);
  const read = await readAttemptDetails(ctx, actor, {
    positions: filtered.positions,
    revisions: filtered.revisions,
    editions: [],
    drafts: [],
  });
  return {
    puzzle_content_completions: completions,
    puzzle_content_attempts: filtered.attempts,
    puzzle_content_positions: read.positions,
    puzzle_content_revisions: read.revisions,
    puzzle_content_drafts: read.drafts,
  };
}

function packProgressFromBundle(
  combined: readonly QueryRow[],
  completions: QueryRow[]
): AttemptBundle {
  const split = splitCombinedAttemptRows(combined);
  const filtered = filterPackProgress(
    split.puzzle_content_attempts,
    completions
  );
  return {
    puzzle_content_completions: completions,
    puzzle_content_attempts: filtered.attempts,
    puzzle_content_positions: within(
      split.puzzle_content_positions,
      'id',
      filtered.positions
    ),
    puzzle_content_revisions: within(
      split.puzzle_content_revisions,
      'id',
      filtered.revisions
    ),
    puzzle_content_drafts: [],
  };
}

export const puzzleContentPackProgress = defineQuery({
  name: 'puzzleContentPackProgress',
  params: z.object({ gameId: contentId }).strict(),
  sampleParams: { gameId: 'game' },
  limit: PACK_PROGRESS_LIMIT,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  async run(ctx, { gameId }) {
    const actor = ctx.env.actorId;
    const bundled = bundledIdPattern(gameId);
    try {
      const [combined, completions] = await Promise.all([
        ctx.db.query(
          packProgressBundleSql({
            actor,
            gameId,
            bundled,
            unfinished: unfinishedBy(actor),
          })
        ),
        ctx.db.query(
          sql`SELECT * FROM puzzle_content_completions WHERE owner_id = ${actor} AND puzzle_revision_id LIKE ${bundled} ORDER BY id`
        ),
      ]);
      if (combined.length <= PACK_PROGRESS_LIMIT) {
        return packProgressFromBundle(combined, completions);
      }
    } catch (error) {
      if (!isMissingRelationError(error)) throw error;
    }
    return packProgressFallback(ctx, actor, gameId, bundled);
  },
});
