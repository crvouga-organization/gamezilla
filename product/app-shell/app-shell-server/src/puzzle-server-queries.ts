import {
  PACK_PROGRESS_LIMIT,
  puzzleContentAttemptsOwned,
  puzzleContentPackProgress,
} from '@libs/game-puzzle-shared-ts/attempt-query';
import { bundledIdPattern } from '@libs/game-puzzle-shared-ts/bundled-content';
import { compareCodeUnit } from '@libs/game-puzzle-shared-ts/code-unit-compare';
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

type AttemptAnswer = Awaited<ReturnType<typeof attemptsOwnedServer>>;

async function attemptsOwnedManyServer(
  ctx: AttemptsQueryCtx,
  requests: readonly AttemptParams[]
): Promise<AttemptAnswer[]> {
  const packReads = requests.filter(isUnfinishedPackRead);
  const togetherPromise: Promise<readonly AttemptAnswer[]> =
    packReads.length === 0
      ? Promise.resolve<AttemptAnswer[]>([])
      : unfinishedPackAttemptsServer(ctx, packReads);
  let next = 0;
  const directSlots: {
    readonly index: number;
    readonly promise: Promise<AttemptAnswer>;
  }[] = [];
  const packSlots = new Map<number, number>();
  for (const [index, request] of requests.entries()) {
    if (isUnfinishedPackRead(request)) {
      packSlots.set(index, next++);
    } else {
      directSlots.push({
        index,
        promise: attemptsOwnedServer(ctx, request),
      });
    }
  }
  const [together, direct] = await Promise.all([
    togetherPromise,
    Promise.all(directSlots.map((slot) => slot.promise)),
  ]);
  const results = new Array<AttemptAnswer>(requests.length);
  for (const [position, slot] of directSlots.entries()) {
    const answer = direct[position];
    if (answer === undefined) {
      throw new Error('attempts owned read answered nothing');
    }
    results[slot.index] = answer;
  }
  for (const [index, slot] of packSlots) {
    const answer = together[slot];
    if (answer === undefined) {
      throw new Error('pack attempts read answered nothing');
    }
    results[index] = answer;
  }
  return results;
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

const OWNED_PUB_PREFIX = '__pub_';
const OWNED_DRAFT_PREFIX = '__draft_';
const OWNED_REV_PREFIX = '__rev_';

const OWNED_PUBLICATION_PROJECTION = sql`
  p.id AS __pub_id,
  p.created_at AS __pub_created_at,
  p.updated_at AS __pub_updated_at,
  p.deleted_at AS __pub_deleted_at,
  p.owner_id AS __pub_owner_id,
  p.game_id AS __pub_game_id,
  p.kind AS __pub_kind,
  p.published_revision_id AS __pub_published_revision_id,
  p.publication_count AS __pub_publication_count,
  p.status AS __pub_status,
  p.published_at AS __pub_published_at,
  p.synthetic_at AS __pub_synthetic_at
`;

const OWNED_DRAFT_PROJECTION = sql`
  dr.id AS __draft_id,
  dr.created_at AS __draft_created_at,
  dr.updated_at AS __draft_updated_at,
  dr.deleted_at AS __draft_deleted_at,
  dr.document_id AS __draft_document_id,
  dr.owner_id AS __draft_owner_id,
  dr.parent_id AS __draft_parent_id,
  dr.title AS __draft_title,
  dr.description AS __draft_description,
  dr.difficulty AS __draft_difficulty,
  dr.definition AS __draft_definition,
  dr.conflicted AS __draft_conflicted,
  dr.validation_status AS __draft_validation_status,
  dr.validation_issues AS __draft_validation_issues,
  dr.validation_solution AS __draft_validation_solution
`;

const OWNED_REVISION_PROJECTION = sql`
  r.id AS __rev_id,
  r.created_at AS __rev_created_at,
  r.updated_at AS __rev_updated_at,
  r.deleted_at AS __rev_deleted_at,
  r.document_id AS __rev_document_id,
  r.owner_id AS __rev_owner_id,
  r.game_id AS __rev_game_id,
  r.kind AS __rev_kind,
  r.edition AS __rev_edition,
  r.title AS __rev_title,
  r.description AS __rev_description,
  r.difficulty AS __rev_difficulty,
  r.definition AS __rev_definition,
  r.rules_version AS __rev_rules_version
`;

function sortedMapValues(byId: ReadonlyMap<string, AttemptRow>): AttemptRow[] {
  return [...byId.values()].sort((a, b) =>
    compareCodeUnit(String(a['id']), String(b['id']))
  );
}

function recordUniqueRow(target: Map<string, AttemptRow>, row: AttemptRow) {
  const id = row['id'];
  if (typeof id === 'string' && !target.has(id)) target.set(id, row);
}

function partitionOwnedRow(row: AttemptRow) {
  const doc: AttemptRow = {};
  const pub: AttemptRow = {};
  const draft: AttemptRow = {};
  const rev: AttemptRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith(OWNED_PUB_PREFIX)) {
      pub[key.slice(OWNED_PUB_PREFIX.length)] = value;
    } else if (key.startsWith(OWNED_DRAFT_PREFIX)) {
      draft[key.slice(OWNED_DRAFT_PREFIX.length)] = value;
    } else if (key.startsWith(OWNED_REV_PREFIX)) {
      rev[key.slice(OWNED_REV_PREFIX.length)] = value;
    } else {
      doc[key] = value;
    }
  }
  return { doc, pub, draft, rev };
}

function splitOwnedContentRows(rows: readonly AttemptRow[]) {
  const documents: AttemptRow[] = [];
  const publications = new Map<string, AttemptRow>();
  const drafts = new Map<string, AttemptRow>();
  const revisions = new Map<string, AttemptRow>();
  for (const row of rows.slice(0, CONTENT_PAGE_SIZE)) {
    const parts = partitionOwnedRow(row);
    documents.push(parts.doc);
    recordUniqueRow(publications, parts.pub);
    recordUniqueRow(drafts, parts.draft);
    recordUniqueRow(revisions, parts.rev);
  }
  return {
    puzzle_content_documents: documents,
    puzzle_content_publications: sortedMapValues(publications),
    puzzle_content_drafts: sortedMapValues(drafts),
    puzzle_content_revisions: sortedMapValues(revisions),
  };
}

export const serverPuzzleContentOwned: typeof puzzleContentOwned = {
  ...puzzleContentOwned,
  async run(ctx, params) {
    const actor = ctx.env.actorId;
    const pageCondition = contentPageCondition(params);
    const joined = await ctx.db.query(sql`
      WITH docs AS (
        SELECT * FROM puzzle_content_documents
        WHERE owner_id = ${actor} AND game_id = ${params.gameId}
          AND ${pageCondition}
        ORDER BY id
        LIMIT 32
      )
      SELECT d.*,
        ${OWNED_PUBLICATION_PROJECTION},
        ${OWNED_DRAFT_PROJECTION},
        ${OWNED_REVISION_PROJECTION}
      FROM docs AS d
      LEFT JOIN puzzle_content_publications AS p
        ON p.owner_id = ${actor} AND p.id = d.id
      LEFT JOIN puzzle_content_drafts AS dr
        ON dr.owner_id = ${actor} AND dr.id = d.working_draft_id
      LEFT JOIN puzzle_content_revisions AS r
        ON r.owner_id = ${actor} AND r.id = d.published_revision_id
      ORDER BY d.id
    `);
    return splitOwnedContentRows(joined);
  },
};
