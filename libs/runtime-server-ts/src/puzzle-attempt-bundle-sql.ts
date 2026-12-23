import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

export type AttemptRow = Record<string, unknown>;

export type AttemptBundle = {
  readonly puzzle_content_attempts: AttemptRow[];
  readonly puzzle_content_positions: AttemptRow[];
  readonly puzzle_content_completions: AttemptRow[];
  readonly puzzle_content_revisions: AttemptRow[];
  readonly puzzle_content_drafts: AttemptRow[];
};

function attemptBundleTail(actor: string): Sql<unknown> {
  return sql`
    pos AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, attempt_id, parent_id, history, conflicted
      FROM puzzle_content_positions
      WHERE owner_id = ${actor}
        AND id IN (SELECT current_position_id FROM sel WHERE current_position_id IS NOT NULL)
    ),
    comp AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id, statistics, best_moves, best_duration_ms
      FROM puzzle_content_completions
      WHERE owner_id = ${actor}
        AND puzzle_revision_id IN (SELECT source_id FROM sel WHERE mode = 'ordinary')
    ),
    rev AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, document_id, game_id, kind, edition, title, description, difficulty, definition, rules_version
      FROM puzzle_content_revisions
      WHERE id IN (
        SELECT source_id FROM sel WHERE mode = 'ordinary'
        UNION
        SELECT pack_revision_id FROM sel WHERE pack_revision_id IS NOT NULL
      )
    ),
    dr AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, document_id, parent_id, title, description, difficulty, definition, conflicted, validation_status, validation_issues, validation_solution
      FROM puzzle_content_drafts
      WHERE owner_id = ${actor}
        AND id IN (SELECT source_id FROM sel WHERE mode = 'playtest')
    )
    SELECT a.id, 'attempt' AS row_kind, a.created_at, a.updated_at, a.deleted_at, a.owner_id, a.puzzle_id, a.source_id, a.game_id, a.mode, a.pack_revision_id, a.current_position_id, a.activity_order, a.rules_version, CAST(NULL AS TEXT) AS attempt_id, CAST(NULL AS TEXT) AS parent_id, CAST(NULL AS TEXT) AS history, CAST(NULL AS BOOLEAN) AS conflicted, CAST(NULL AS TEXT) AS puzzle_revision_id, CAST(NULL AS TEXT) AS position_id, CAST(NULL AS TEXT) AS statistics, CAST(NULL AS TEXT) AS document_id, CAST(NULL AS TEXT) AS kind, CAST(NULL AS BIGINT) AS edition, CAST(NULL AS TEXT) AS title, CAST(NULL AS TEXT) AS description, CAST(NULL AS TEXT) AS difficulty, CAST(NULL AS TEXT) AS definition, CAST(NULL AS TEXT) AS validation_status, CAST(NULL AS TEXT) AS validation_issues, CAST(NULL AS TEXT) AS validation_solution, a.active_ms AS active_ms, CAST(NULL AS BIGINT) AS best_moves, CAST(NULL AS BIGINT) AS best_duration_ms
    FROM sel AS a
    UNION ALL
    SELECT p.id, 'position', p.created_at, p.updated_at, p.deleted_at, p.owner_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), p.attempt_id, p.parent_id, p.history, p.conflicted, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT)
    FROM pos AS p
    UNION ALL
    SELECT c.id, 'completion', c.created_at, c.updated_at, c.deleted_at, c.owner_id, c.puzzle_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), c.attempt_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BOOLEAN), c.puzzle_revision_id, c.position_id, c.statistics, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), c.best_moves, c.best_duration_ms
    FROM comp AS c
    UNION ALL
    SELECT r.id, 'revision', r.created_at, r.updated_at, r.deleted_at, r.owner_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), r.game_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), r.rules_version, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BOOLEAN), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), r.document_id, r.kind, r.edition, r.title, r.description, r.difficulty, r.definition, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT)
    FROM rev AS r
    UNION ALL
    SELECT d.id, 'draft', d.created_at, d.updated_at, d.deleted_at, d.owner_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), CAST(NULL AS TEXT), d.parent_id, CAST(NULL AS TEXT), d.conflicted, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), d.document_id, CAST(NULL AS TEXT), CAST(NULL AS BIGINT), d.title, d.description, d.difficulty, d.definition, d.validation_status, d.validation_issues, d.validation_solution, CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT)
    FROM dr AS d
    ORDER BY 2, 1
  `;
}

export function attemptsOwnedBundleSql(args: {
  readonly actor: string;
  readonly gameId: string;
  readonly selected: Sql<unknown>;
  readonly source: Sql<unknown>;
  readonly pack: Sql<unknown>;
  readonly unfinished: Sql<unknown>;
}): Sql<unknown> {
  return sql`
    WITH sel AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, active_ms
      FROM puzzle_content_attempts
      WHERE owner_id = ${args.actor} AND game_id = ${args.gameId}
        AND ${args.selected} AND ${args.source} AND ${args.pack} AND ${args.unfinished}
      ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
      LIMIT 32
    ),
    ${attemptBundleTail(args.actor)}
  `;
}

export function unfinishedPackAttemptsBundleSql(args: {
  readonly actor: string;
  readonly games: Sql<unknown>;
  readonly older: Sql<unknown>;
  readonly packs: Sql<unknown>;
  readonly unfinished: Sql<unknown>;
}): Sql<unknown> {
  return sql`
    WITH sel AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, active_ms
      FROM (
        SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, active_ms,
          ROW_NUMBER() OVER (
            PARTITION BY game_id, pack_revision_id
            ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
          ) AS recency
        FROM puzzle_content_attempts
        WHERE owner_id = ${args.actor} AND game_id IN (${args.games})
          AND ${args.older} AND pack_revision_id IN (${args.packs}) AND ${args.unfinished}
      ) AS ranked
      WHERE CAST(ranked.recency AS BIGINT) <= 32
    ),
    ${attemptBundleTail(args.actor)}
  `;
}

export function packProgressBundleSql(args: {
  readonly actor: string;
  readonly gameId: string;
  readonly bundled: string;
}): Sql<unknown> {
  return sql`
    WITH sel AS (
      SELECT ranked.id, ranked.created_at, ranked.updated_at, ranked.deleted_at, ranked.owner_id, ranked.puzzle_id, ranked.source_id, ranked.game_id, ranked.mode, ranked.pack_revision_id, ranked.current_position_id, ranked.activity_order, ranked.rules_version, ranked.active_ms,
        CASE WHEN c.id IS NULL THEN 1 ELSE 0 END AS is_unfinished
      FROM (
        SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, active_ms,
          ROW_NUMBER() OVER (
            PARTITION BY pack_revision_id, source_id
            ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
          ) AS recency
        FROM puzzle_content_attempts
        WHERE owner_id = ${args.actor} AND game_id = ${args.gameId}
          AND pack_revision_id LIKE ${args.bundled} AND mode = 'ordinary'
      ) AS ranked
      LEFT JOIN puzzle_content_completions AS c
        ON c.owner_id = ${args.actor} AND c.puzzle_revision_id = ranked.source_id
      WHERE c.id IS NULL
        OR (CAST(ranked.recency AS BIGINT) = 1 AND c.statistics LIKE '%"stars"%')
    )
    SELECT a.id, 'attempt' AS row_kind, a.created_at, a.updated_at, a.deleted_at, a.owner_id, a.puzzle_id, a.source_id, a.game_id, a.mode, a.pack_revision_id, a.current_position_id, a.activity_order, a.rules_version, CAST(NULL AS TEXT) AS attempt_id, CAST(NULL AS TEXT) AS parent_id, CAST(NULL AS TEXT) AS history, CAST(NULL AS BOOLEAN) AS conflicted, CAST(NULL AS TEXT) AS document_id, CAST(NULL AS TEXT) AS kind, CAST(NULL AS BIGINT) AS edition, CAST(NULL AS TEXT) AS title, CAST(NULL AS TEXT) AS description, CAST(NULL AS TEXT) AS difficulty, CAST(NULL AS TEXT) AS definition, a.active_ms AS active_ms
    FROM sel AS a
    UNION ALL
    SELECT p.id, 'position', p.created_at, p.updated_at, p.deleted_at, p.owner_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS BIGINT), p.attempt_id, p.parent_id, p.history, p.conflicted, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT)
    FROM puzzle_content_positions AS p
    WHERE p.owner_id = ${args.actor}
      AND p.id IN (SELECT current_position_id FROM sel WHERE current_position_id IS NOT NULL)
    UNION ALL
    SELECT r.id, 'revision', r.created_at, r.updated_at, r.deleted_at, r.owner_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), r.game_id, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BIGINT), r.rules_version, CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS TEXT), CAST(NULL AS BOOLEAN), r.document_id, r.kind, r.edition, r.title, r.description, r.difficulty, r.definition, CAST(NULL AS BIGINT)
    FROM puzzle_content_revisions AS r
    WHERE r.id IN (
      SELECT source_id FROM sel WHERE is_unfinished = 1
      UNION
      SELECT pack_revision_id FROM sel WHERE is_unfinished = 1 AND pack_revision_id IS NOT NULL
    )
    ORDER BY 2, 1
  `;
}

function baseFields(row: AttemptRow) {
  return {
    id: row['id'],
    created_at: row['created_at'],
    updated_at: row['updated_at'],
    deleted_at: row['deleted_at'],
    owner_id: row['owner_id'],
  };
}

function toAttemptRow(row: AttemptRow): AttemptRow {
  return {
    ...baseFields(row),
    puzzle_id: row['puzzle_id'],
    source_id: row['source_id'],
    game_id: row['game_id'],
    mode: row['mode'],
    pack_revision_id: row['pack_revision_id'],
    current_position_id: row['current_position_id'],
    activity_order: row['activity_order'],
    rules_version: row['rules_version'],
    active_ms: row['active_ms'],
  };
}

function toPositionRow(row: AttemptRow): AttemptRow {
  return {
    ...baseFields(row),
    attempt_id: row['attempt_id'],
    parent_id: row['parent_id'],
    history: row['history'],
    conflicted: row['conflicted'],
  };
}

function toCompletionRow(row: AttemptRow): AttemptRow {
  return {
    ...baseFields(row),
    puzzle_id: row['puzzle_id'],
    puzzle_revision_id: row['puzzle_revision_id'],
    attempt_id: row['attempt_id'],
    position_id: row['position_id'],
    statistics: row['statistics'],
    best_moves: row['best_moves'],
    best_duration_ms: row['best_duration_ms'],
  };
}

function toRevisionRow(row: AttemptRow): AttemptRow {
  return {
    ...baseFields(row),
    document_id: row['document_id'],
    game_id: row['game_id'],
    kind: row['kind'],
    edition: row['edition'],
    title: row['title'],
    description: row['description'],
    difficulty: row['difficulty'],
    definition: row['definition'],
    rules_version: row['rules_version'],
  };
}

function toDraftRow(row: AttemptRow): AttemptRow {
  return {
    ...baseFields(row),
    document_id: row['document_id'],
    parent_id: row['parent_id'],
    title: row['title'],
    description: row['description'],
    difficulty: row['difficulty'],
    definition: row['definition'],
    conflicted: row['conflicted'],
    validation_status: row['validation_status'],
    validation_issues: row['validation_issues'],
    validation_solution: row['validation_solution'],
  };
}

function compareNonNullDesc(a: unknown, b: unknown): number {
  if (a instanceof Date || b instanceof Date) {
    const am = a instanceof Date ? a.getTime() : Date.parse(String(a));
    const bm = b instanceof Date ? b.getTime() : Date.parse(String(b));
    return bm - am;
  }
  if (typeof a === 'number' && typeof b === 'number') return b - a;
  const as = String(a);
  const bs = String(b);
  return as === bs ? 0 : as < bs ? 1 : -1;
}

function compareDescNullable(a: unknown, b: unknown): number {
  const aNull = a === null || a === undefined;
  const bNull = b === null || b === undefined;
  if (aNull || bNull) return aNull === bNull ? 0 : aNull ? 1 : -1;
  return compareNonNullDesc(a, b);
}

function compareAttemptsRecent(a: AttemptRow, b: AttemptRow): number {
  const order = compareDescNullable(a['activity_order'], b['activity_order']);
  if (order !== 0) return order;
  const updated = compareDescNullable(a['updated_at'], b['updated_at']);
  if (updated !== 0) return updated;
  return compareDescNullable(a['id'], b['id']);
}

export function splitCombinedAttemptRows(
  rows: readonly AttemptRow[]
): AttemptBundle {
  const attempts: AttemptRow[] = [];
  const positions: AttemptRow[] = [];
  const completions: AttemptRow[] = [];
  const revisions: AttemptRow[] = [];
  const drafts: AttemptRow[] = [];
  for (const row of rows) {
    const kind = row['row_kind'];
    if (kind === 'attempt') attempts.push(toAttemptRow(row));
    else if (kind === 'position') positions.push(toPositionRow(row));
    else if (kind === 'completion') completions.push(toCompletionRow(row));
    else if (kind === 'revision') revisions.push(toRevisionRow(row));
    else if (kind === 'draft') drafts.push(toDraftRow(row));
  }
  attempts.sort(compareAttemptsRecent);
  return {
    puzzle_content_attempts: attempts,
    puzzle_content_positions: positions,
    puzzle_content_completions: completions,
    puzzle_content_revisions: revisions,
    puzzle_content_drafts: drafts,
  };
}

export function isMissingRelationError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? error.code : undefined;
  return (
    code === '42P01' || /no such table|does not exist/i.test(error.message)
  );
}
