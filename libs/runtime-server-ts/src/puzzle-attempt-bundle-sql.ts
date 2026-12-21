import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

export type AttemptRow = Record<string, unknown>;

export type AttemptBundle = {
  readonly puzzle_content_attempts: AttemptRow[];
  readonly puzzle_content_positions: AttemptRow[];
  readonly puzzle_content_completions: AttemptRow[];
  readonly puzzle_content_revisions: AttemptRow[];
  readonly puzzle_content_drafts: AttemptRow[];
};

function attemptBundleUnionSql(args: {
  readonly actor: string;
  readonly includeCompletions: boolean;
  readonly includeDrafts: boolean;
  readonly onlyUnfinishedRevisions?: boolean;
}): Sql<unknown> {
  const completionsBranch = args.includeCompletions
    ? sql`
      UNION ALL
      SELECT
        'completion' AS row_kind,
        c.id,
        c.created_at,
        c.updated_at,
        c.deleted_at,
        c.owner_id,
        c.puzzle_id,
        NULL AS source_id,
        NULL AS game_id,
        NULL AS mode,
        NULL AS pack_revision_id,
        NULL AS current_position_id,
        NULL AS activity_order,
        NULL AS rules_version,
        c.attempt_id,
        NULL AS parent_id,
        NULL AS history,
        NULL AS conflicted,
        c.puzzle_revision_id,
        c.position_id,
        c.statistics,
        NULL AS document_id,
        NULL AS kind,
        NULL AS edition,
        NULL AS title,
        NULL AS description,
        NULL AS difficulty,
        NULL AS definition,
        NULL AS validation_status,
        NULL AS validation_issues,
        NULL AS validation_solution
      FROM puzzle_content_completions AS c
      WHERE c.owner_id = ${args.actor}
        AND c.puzzle_revision_id IN (SELECT source_id FROM sel WHERE mode = 'ordinary')
    `
    : sql``;
  const revisionFilter =
    args.onlyUnfinishedRevisions === true
      ? sql`
        SELECT source_id FROM sel WHERE is_unfinished = 1
        UNION
        SELECT pack_revision_id FROM sel WHERE is_unfinished = 1 AND pack_revision_id IS NOT NULL
      `
      : sql`
        SELECT source_id FROM sel WHERE mode = 'ordinary'
        UNION
        SELECT pack_revision_id FROM sel WHERE pack_revision_id IS NOT NULL
      `;
  const draftsBranch = args.includeDrafts
    ? sql`
      UNION ALL
      SELECT
        'draft' AS row_kind,
        d.id,
        d.created_at,
        d.updated_at,
        d.deleted_at,
        d.owner_id,
        NULL AS puzzle_id,
        NULL AS source_id,
        NULL AS game_id,
        NULL AS mode,
        NULL AS pack_revision_id,
        NULL AS current_position_id,
        NULL AS activity_order,
        NULL AS rules_version,
        NULL AS attempt_id,
        d.parent_id,
        NULL AS history,
        d.conflicted,
        NULL AS puzzle_revision_id,
        NULL AS position_id,
        NULL AS statistics,
        d.document_id,
        NULL AS kind,
        NULL AS edition,
        d.title,
        d.description,
        d.difficulty,
        d.definition,
        d.validation_status,
        d.validation_issues,
        d.validation_solution
      FROM puzzle_content_drafts AS d
      WHERE d.owner_id = ${args.actor}
        AND d.id IN (SELECT source_id FROM sel WHERE mode = 'playtest')
    `
    : sql``;
  return sql`
    SELECT
      'attempt' AS row_kind,
      a.id,
      a.created_at,
      a.updated_at,
      a.deleted_at,
      a.owner_id,
      a.puzzle_id,
      a.source_id,
      a.game_id,
      a.mode,
      a.pack_revision_id,
      a.current_position_id,
      a.activity_order,
      a.rules_version,
      NULL AS attempt_id,
      NULL AS parent_id,
      NULL AS history,
      NULL AS conflicted,
      NULL AS puzzle_revision_id,
      NULL AS position_id,
      NULL AS statistics,
      NULL AS document_id,
      NULL AS kind,
      NULL AS edition,
      NULL AS title,
      NULL AS description,
      NULL AS difficulty,
      NULL AS definition,
      NULL AS validation_status,
      NULL AS validation_issues,
      NULL AS validation_solution
    FROM sel AS a
    UNION ALL
    SELECT
      'position' AS row_kind,
      p.id,
      p.created_at,
      p.updated_at,
      p.deleted_at,
      p.owner_id,
      NULL AS puzzle_id,
      NULL AS source_id,
      NULL AS game_id,
      NULL AS mode,
      NULL AS pack_revision_id,
      NULL AS current_position_id,
      NULL AS activity_order,
      NULL AS rules_version,
      p.attempt_id,
      p.parent_id,
      p.history,
      p.conflicted,
      NULL AS puzzle_revision_id,
      NULL AS position_id,
      NULL AS statistics,
      NULL AS document_id,
      NULL AS kind,
      NULL AS edition,
      NULL AS title,
      NULL AS description,
      NULL AS difficulty,
      NULL AS definition,
      NULL AS validation_status,
      NULL AS validation_issues,
      NULL AS validation_solution
    FROM puzzle_content_positions AS p
    WHERE p.owner_id = ${args.actor}
      AND p.id IN (SELECT current_position_id FROM sel WHERE current_position_id IS NOT NULL)
    ${completionsBranch}
    UNION ALL
    SELECT
      'revision' AS row_kind,
      r.id,
      r.created_at,
      r.updated_at,
      r.deleted_at,
      r.owner_id,
      NULL AS puzzle_id,
      NULL AS source_id,
      r.game_id,
      NULL AS mode,
      NULL AS pack_revision_id,
      NULL AS current_position_id,
      NULL AS activity_order,
      r.rules_version,
      NULL AS attempt_id,
      NULL AS parent_id,
      NULL AS history,
      NULL AS conflicted,
      NULL AS puzzle_revision_id,
      NULL AS position_id,
      NULL AS statistics,
      r.document_id,
      r.kind,
      r.edition,
      r.title,
      r.description,
      r.difficulty,
      r.definition,
      NULL AS validation_status,
      NULL AS validation_issues,
      NULL AS validation_solution
    FROM puzzle_content_revisions AS r
    WHERE r.id IN (${revisionFilter})
    ${draftsBranch}
    ORDER BY row_kind, id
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
      SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version
      FROM puzzle_content_attempts
      WHERE owner_id = ${args.actor} AND game_id = ${args.gameId}
        AND ${args.selected} AND ${args.source} AND ${args.pack} AND ${args.unfinished}
      ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
      LIMIT 32
    )
    ${attemptBundleUnionSql({
      actor: args.actor,
      includeCompletions: true,
      includeDrafts: true,
    })}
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
      SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version
      FROM (
        SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version,
          ROW_NUMBER() OVER (
            PARTITION BY game_id, pack_revision_id
            ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
          ) AS recency
        FROM puzzle_content_attempts
        WHERE owner_id = ${args.actor} AND game_id IN (${args.games})
          AND ${args.older} AND pack_revision_id IN (${args.packs}) AND ${args.unfinished}
      ) AS ranked
      WHERE CAST(ranked.recency AS BIGINT) <= 32
    )
    ${attemptBundleUnionSql({
      actor: args.actor,
      includeCompletions: true,
      includeDrafts: true,
    })}
  `;
}

export function packProgressBundleSql(args: {
  readonly actor: string;
  readonly gameId: string;
  readonly bundled: string;
}): Sql<unknown> {
  return sql`
    WITH sel AS (
      SELECT ranked.id, ranked.created_at, ranked.updated_at, ranked.deleted_at, ranked.owner_id, ranked.puzzle_id, ranked.source_id, ranked.game_id, ranked.mode, ranked.pack_revision_id, ranked.current_position_id, ranked.activity_order, ranked.rules_version,
        CASE WHEN c.id IS NULL THEN 1 ELSE 0 END AS is_unfinished
      FROM (
        SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version,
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
      WHERE CAST(ranked.recency AS BIGINT) = 1 OR c.id IS NULL
    )
    ${attemptBundleUnionSql({
      actor: args.actor,
      includeCompletions: false,
      includeDrafts: false,
      onlyUnfinishedRevisions: true,
    })}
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
