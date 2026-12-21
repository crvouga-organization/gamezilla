import {
  PACK_PROGRESS_LIMIT,
  puzzleContentAttemptsOwned,
  puzzleContentPackProgress,
} from '@libs/game-puzzle-shared-ts/attempt-query';
import { bundledIdPattern } from '@libs/game-puzzle-shared-ts/bundled-content';
import { puzzleContentOwned } from '@libs/game-puzzle-shared-ts/content-queries';
import {
  CONTENT_PAGE_SIZE,
  contentIds,
  contentPageCondition,
} from '@libs/game-puzzle-shared-ts/content-query-scope';
import { savedStars } from '@libs/game-puzzle-shared-ts/puzzle-stars';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  type AttemptBundle,
  type AttemptRow,
  attemptsOwnedBundleSql,
  isMissingRelationError,
  packProgressBundleSql,
  splitCombinedAttemptRows,
  unfinishedPackAttemptsBundleSql,
} from './puzzle-attempt-bundle-sql';

type AttemptsQueryCtx = Parameters<typeof puzzleContentAttemptsOwned.run>[0];
type AttemptParams = Parameters<typeof puzzleContentAttemptsOwned.run>[1];
type PackProgressCtx = Parameters<typeof puzzleContentPackProgress.run>[0];
type PackProgressParams = Parameters<typeof puzzleContentPackProgress.run>[1];

const ATTEMPTS_OWNED_LIMIT = CONTENT_PAGE_SIZE * 5;
const FIRST_PAGE = {
  beforeOrder: Number.MAX_SAFE_INTEGER,
  beforeAt: '9999-12-31T23:59:59.999Z',
  beforeId: '',
} as const;

type PackAttemptParams = AttemptParams & {
  readonly packRevisionId: string;
  readonly attemptId: undefined;
  readonly sourceId: undefined;
};

function olderThan(cursor: Pick<AttemptParams, keyof typeof FIRST_PAGE>) {
  return sql`(activity_order < ${cursor.beforeOrder} OR (activity_order = ${cursor.beforeOrder} AND (updated_at < ${cursor.beforeAt} OR (updated_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))))`;
}

function unfinishedBy(actor: string) {
  return sql`NOT EXISTS (SELECT c.id FROM puzzle_content_completions c WHERE c.owner_id = ${actor} AND c.puzzle_revision_id = puzzle_content_attempts.source_id)`;
}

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
  rows: readonly AttemptRow[],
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
    const editions = own.flatMap((row) =>
      row['mode'] === 'ordinary' ? [String(row['source_id'])] : []
    );
    const packs = own.flatMap((row) =>
      typeof row['pack_revision_id'] === 'string'
        ? [row['pack_revision_id']]
        : []
    );
    const drafts = own.flatMap((row) =>
      row['mode'] === 'playtest' ? [String(row['source_id'])] : []
    );
    return {
      puzzle_content_attempts: own,
      puzzle_content_positions: within(
        bundle.puzzle_content_positions,
        'id',
        own.map((row) => String(row['current_position_id']))
      ),
      puzzle_content_completions: within(
        bundle.puzzle_content_completions,
        'puzzle_revision_id',
        editions
      ),
      puzzle_content_revisions: within(bundle.puzzle_content_revisions, 'id', [
        ...editions,
        ...packs,
      ]),
      puzzle_content_drafts: within(bundle.puzzle_content_drafts, 'id', drafts),
    };
  });
}

async function attemptsOwnedServer(
  ctx: AttemptsQueryCtx,
  params: AttemptParams
) {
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
  return puzzleContentAttemptsOwned.run(ctx, params);
}

async function unfinishedPackAttemptsServer(
  ctx: AttemptsQueryCtx,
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
  if (puzzleContentAttemptsOwned.runMany !== undefined) {
    return puzzleContentAttemptsOwned.runMany(ctx, requests);
  }
  return Promise.all(
    requests.map((request) => puzzleContentAttemptsOwned.run(ctx, request))
  );
}

async function attemptsOwnedManyServer(
  ctx: AttemptsQueryCtx,
  requests: readonly AttemptParams[]
) {
  const packReads = requests.filter(isUnfinishedPackRead);
  const together =
    packReads.length === 0
      ? []
      : await unfinishedPackAttemptsServer(ctx, packReads);
  let next = 0;
  return Promise.all(
    requests.map(async (request) => {
      if (!isUnfinishedPackRead(request)) {
        return attemptsOwnedServer(ctx, request);
      }
      const answer = together[next++];
      if (answer === undefined) {
        throw new Error('pack attempts read answered nothing');
      }
      return answer;
    })
  );
}

function packProgressFromBundle(
  combined: readonly AttemptRow[],
  completions: AttemptRow[]
): AttemptBundle {
  const split = splitCombinedAttemptRows(combined);
  const credits = new Map(
    completions.map((row) => [row['puzzle_revision_id'], row])
  );
  const attempts: AttemptRow[] = [];
  const positions: string[] = [];
  const revisions = new Set<string>();
  for (const row of split.puzzle_content_attempts) {
    const credit = credits.get(row['source_id']);
    if (credit && savedStars(String(credit['statistics'])) === undefined) {
      continue;
    }
    attempts.push(row);
    positions.push(String(row['current_position_id']));
    if (!credit) {
      revisions.add(String(row['source_id']));
      revisions.add(String(row['pack_revision_id']));
    }
  }
  return {
    puzzle_content_completions: completions,
    puzzle_content_attempts: attempts,
    puzzle_content_positions: within(
      split.puzzle_content_positions,
      'id',
      positions
    ),
    puzzle_content_revisions: within(split.puzzle_content_revisions, 'id', [
      ...revisions,
    ]),
    puzzle_content_drafts: [],
  };
}

async function packProgressServer(
  ctx: PackProgressCtx,
  params: PackProgressParams
) {
  const actor = ctx.env.actorId;
  const bundled = bundledIdPattern(params.gameId);
  try {
    const [combined, completions] = await Promise.all([
      ctx.db.query(
        packProgressBundleSql({
          actor,
          gameId: params.gameId,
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
  return puzzleContentPackProgress.run(ctx, params);
}

export const serverPuzzleContentAttemptsOwned: typeof puzzleContentAttemptsOwned =
  {
    ...puzzleContentAttemptsOwned,
    run: attemptsOwnedServer,
    runMany: attemptsOwnedManyServer,
  };

export const serverPuzzleContentPackProgress: typeof puzzleContentPackProgress =
  {
    ...puzzleContentPackProgress,
    run: packProgressServer,
  };

export const serverPuzzleContentOwned: typeof puzzleContentOwned = {
  ...puzzleContentOwned,
  async run(ctx, params) {
    const actor = ctx.env.actorId;
    const pageCondition = contentPageCondition(params);
    const [documents, publications, drafts, revisions] = await Promise.all([
      ctx.db.query(sql`
        SELECT * FROM puzzle_content_documents
        WHERE owner_id = ${actor} AND game_id = ${params.gameId}
          AND ${pageCondition}
        ORDER BY id
      `),
      ctx.db.query(sql`
        WITH docs AS (
          SELECT id FROM puzzle_content_documents
          WHERE owner_id = ${actor} AND game_id = ${params.gameId}
            AND ${pageCondition}
          ORDER BY id
          LIMIT 32
        )
        SELECT * FROM puzzle_content_publications
        WHERE owner_id = ${actor}
          AND id IN (SELECT id FROM docs)
        ORDER BY id
      `),
      ctx.db.query(sql`
        WITH docs AS (
          SELECT working_draft_id FROM puzzle_content_documents
          WHERE owner_id = ${actor} AND game_id = ${params.gameId}
            AND ${pageCondition}
          ORDER BY id
          LIMIT 32
        )
        SELECT * FROM puzzle_content_drafts
        WHERE owner_id = ${actor}
          AND id IN (SELECT working_draft_id FROM docs WHERE working_draft_id IS NOT NULL)
        ORDER BY id
      `),
      ctx.db.query(sql`
        WITH docs AS (
          SELECT published_revision_id FROM puzzle_content_documents
          WHERE owner_id = ${actor} AND game_id = ${params.gameId}
            AND ${pageCondition}
          ORDER BY id
          LIMIT 32
        )
        SELECT * FROM puzzle_content_revisions
        WHERE owner_id = ${actor}
          AND id IN (SELECT published_revision_id FROM docs WHERE published_revision_id IS NOT NULL)
        ORDER BY id
      `),
    ]);
    return {
      puzzle_content_documents: documents.slice(0, CONTENT_PAGE_SIZE),
      puzzle_content_publications: publications,
      puzzle_content_drafts: drafts,
      puzzle_content_revisions: revisions,
    };
  },
};
