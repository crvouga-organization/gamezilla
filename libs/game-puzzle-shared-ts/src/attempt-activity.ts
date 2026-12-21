import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

export async function nextAttemptActivity(
  tx: MutationDb,
  ownerId: string
): Promise<number> {
  const rows = await tx.query(sql<{ latest: number | null }>`
    SELECT MAX(activity_order) AS latest FROM puzzle_content_attempts WHERE owner_id = ${ownerId}
  `);
  return (rows[0]?.latest ?? 0) + 1;
}

export type AttemptBundle = {
  readonly puzzle_content_attempts: QueryRow[];
  readonly puzzle_content_positions: QueryRow[];
  readonly puzzle_content_completions: QueryRow[];
  readonly puzzle_content_revisions: QueryRow[];
  readonly puzzle_content_drafts: QueryRow[];
};

const ATTEMPT_BUNDLE_TAIL = sql`
  pos AS (
    SELECT id, created_at, updated_at, deleted_at, owner_id, attempt_id, parent_id, history, conflicted
    FROM puzzle_content_positions
    WHERE owner_id IN (SELECT owner_id FROM sel)
      AND id IN (SELECT current_position_id FROM sel WHERE current_position_id IS NOT NULL)
  ),
  comp AS (
    SELECT id, created_at, updated_at, deleted_at, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id, statistics
    FROM puzzle_content_completions
    WHERE owner_id IN (SELECT owner_id FROM sel)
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
    WHERE owner_id IN (SELECT owner_id FROM sel)
      AND id IN (SELECT source_id FROM sel WHERE mode = 'playtest')
  ),
  payload AS (
    SELECT id, 'attempt' AS row_kind FROM sel
    UNION ALL
    SELECT id, 'position' AS row_kind FROM pos
    UNION ALL
    SELECT id, 'completion' AS row_kind FROM comp
    UNION ALL
    SELECT id, 'revision' AS row_kind FROM rev
    UNION ALL
    SELECT id, 'draft' AS row_kind FROM dr
  )
  SELECT
    payload.row_kind,
    payload.id,
    COALESCE(a.created_at, p.created_at, c.created_at, r.created_at, d.created_at) AS created_at,
    COALESCE(a.updated_at, p.updated_at, c.updated_at, r.updated_at, d.updated_at) AS updated_at,
    COALESCE(a.deleted_at, p.deleted_at, c.deleted_at, r.deleted_at, d.deleted_at) AS deleted_at,
    COALESCE(a.owner_id, p.owner_id, c.owner_id, r.owner_id, d.owner_id) AS owner_id,
    COALESCE(a.puzzle_id, c.puzzle_id) AS puzzle_id,
    a.source_id,
    COALESCE(a.game_id, r.game_id) AS game_id,
    a.mode,
    a.pack_revision_id,
    a.current_position_id,
    a.activity_order,
    COALESCE(a.rules_version, r.rules_version) AS rules_version,
    COALESCE(p.attempt_id, c.attempt_id) AS attempt_id,
    COALESCE(p.parent_id, d.parent_id) AS parent_id,
    p.history,
    COALESCE(p.conflicted, d.conflicted) AS conflicted,
    c.puzzle_revision_id,
    c.position_id,
    c.statistics,
    COALESCE(r.document_id, d.document_id) AS document_id,
    r.kind,
    r.edition,
    COALESCE(r.title, d.title) AS title,
    COALESCE(r.description, d.description) AS description,
    COALESCE(r.difficulty, d.difficulty) AS difficulty,
    COALESCE(r.definition, d.definition) AS definition,
    d.validation_status,
    d.validation_issues,
    d.validation_solution
  FROM payload
  LEFT JOIN sel AS a ON payload.row_kind = 'attempt' AND a.id = payload.id
  LEFT JOIN pos AS p ON payload.row_kind = 'position' AND p.id = payload.id
  LEFT JOIN comp AS c ON payload.row_kind = 'completion' AND c.id = payload.id
  LEFT JOIN rev AS r ON payload.row_kind = 'revision' AND r.id = payload.id
  LEFT JOIN dr AS d ON payload.row_kind = 'draft' AND d.id = payload.id
  ORDER BY payload.row_kind, payload.id
`;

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
    ),
    ${ATTEMPT_BUNDLE_TAIL}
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
      SELECT puzzle_content_attempts.id, puzzle_content_attempts.created_at, puzzle_content_attempts.updated_at,
        puzzle_content_attempts.deleted_at, puzzle_content_attempts.owner_id, puzzle_content_attempts.puzzle_id,
        puzzle_content_attempts.source_id, puzzle_content_attempts.game_id, puzzle_content_attempts.mode,
        puzzle_content_attempts.pack_revision_id, puzzle_content_attempts.current_position_id,
        puzzle_content_attempts.activity_order, puzzle_content_attempts.rules_version
      FROM puzzle_content_attempts
      INNER JOIN (
        SELECT id AS attempt_id, ROW_NUMBER() OVER (
          PARTITION BY game_id, pack_revision_id
          ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
        ) AS recency
        FROM puzzle_content_attempts
        WHERE owner_id = ${args.actor} AND game_id IN (${args.games})
          AND ${args.older} AND pack_revision_id IN (${args.packs}) AND ${args.unfinished}
      ) AS ranked ON ranked.attempt_id = puzzle_content_attempts.id
      WHERE CAST(ranked.recency AS BIGINT) <= 32
    ),
    ${ATTEMPT_BUNDLE_TAIL}
  `;
}

export function packProgressBundleSql(args: {
  readonly actor: string;
  readonly gameId: string;
  readonly bundled: string;
  readonly unfinished: Sql<unknown>;
}): Sql<unknown> {
  return sql`
    WITH sel AS (
      SELECT puzzle_content_attempts.id, puzzle_content_attempts.created_at, puzzle_content_attempts.updated_at,
        puzzle_content_attempts.deleted_at, puzzle_content_attempts.owner_id, puzzle_content_attempts.puzzle_id,
        puzzle_content_attempts.source_id, puzzle_content_attempts.game_id, puzzle_content_attempts.mode,
        puzzle_content_attempts.pack_revision_id, puzzle_content_attempts.current_position_id,
        puzzle_content_attempts.activity_order, puzzle_content_attempts.rules_version
      FROM puzzle_content_attempts
      INNER JOIN (
        SELECT id AS attempt_id, ROW_NUMBER() OVER (
          PARTITION BY pack_revision_id, source_id
          ORDER BY activity_order DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
        ) AS recency
        FROM puzzle_content_attempts
        WHERE owner_id = ${args.actor} AND game_id = ${args.gameId}
          AND pack_revision_id LIKE ${args.bundled} AND mode = 'ordinary'
      ) AS ranked ON ranked.attempt_id = puzzle_content_attempts.id
      WHERE CAST(ranked.recency AS BIGINT) = 1 OR ${args.unfinished}
    ),
    ${ATTEMPT_BUNDLE_TAIL}
  `;
}

function baseFields(row: QueryRow) {
  return {
    id: row['id'],
    created_at: row['created_at'],
    updated_at: row['updated_at'],
    deleted_at: row['deleted_at'],
    owner_id: row['owner_id'],
  };
}

function toAttemptRow(row: QueryRow): QueryRow {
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

function toPositionRow(row: QueryRow): QueryRow {
  return {
    ...baseFields(row),
    attempt_id: row['attempt_id'],
    parent_id: row['parent_id'],
    history: row['history'],
    conflicted: row['conflicted'],
  };
}

function toCompletionRow(row: QueryRow): QueryRow {
  return {
    ...baseFields(row),
    puzzle_id: row['puzzle_id'],
    puzzle_revision_id: row['puzzle_revision_id'],
    attempt_id: row['attempt_id'],
    position_id: row['position_id'],
    statistics: row['statistics'],
  };
}

function toRevisionRow(row: QueryRow): QueryRow {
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

function toDraftRow(row: QueryRow): QueryRow {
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

function compareAttemptsRecent(a: QueryRow, b: QueryRow): number {
  const order = compareDescNullable(a['activity_order'], b['activity_order']);
  if (order !== 0) return order;
  const updated = compareDescNullable(a['updated_at'], b['updated_at']);
  if (updated !== 0) return updated;
  return compareDescNullable(a['id'], b['id']);
}

export function splitCombinedAttemptRows(
  rows: readonly QueryRow[]
): AttemptBundle {
  const attempts: QueryRow[] = [];
  const positions: QueryRow[] = [];
  const completions: QueryRow[] = [];
  const revisions: QueryRow[] = [];
  const drafts: QueryRow[] = [];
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
