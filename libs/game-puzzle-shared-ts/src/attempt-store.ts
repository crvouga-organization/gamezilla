import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { rememberRead } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  type MutationCtx,
  type MutationDb,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { AttemptPosition, ContentAttempt } from './attempt-types';
import { bundledEdition, type ContentMutationCtx } from './content-store';

export type AttemptWithSourceRow = ContentAttempt & {
  readonly source_document_id: string | null;
  readonly source_definition: string | null;
};

function isAttemptWithSourceRows(
  value: unknown
): value is AttemptWithSourceRow[] {
  return Array.isArray(value);
}

function isContentAttemptRows(value: unknown): value is ContentAttempt[] {
  return Array.isArray(value);
}

export function readAttemptWithSourceFromTx(
  tx: MutationDb,
  attemptId: string
): Promise<AttemptWithSourceRow[]> {
  return rememberRead(
    tx,
    `puzzle-attempt-with-source:${attemptId}`,
    () =>
      tx.query(sql<AttemptWithSourceRow>`
        SELECT a.id, a.owner_id, a.puzzle_id, a.source_id, a.game_id, a.mode,
               a.pack_revision_id, a.current_position_id, a.activity_order,
               a.rules_version, a.deleted_at, a.created_at, a.updated_at, a.active_ms,
               CASE WHEN a.mode = 'playtest' THEN d.document_id ELSE r.document_id END AS source_document_id,
               CASE WHEN a.mode = 'playtest' THEN d.definition ELSE r.definition END AS source_definition
          FROM puzzle_content_attempts a
          LEFT JOIN puzzle_content_drafts d
            ON a.mode = 'playtest' AND d.id = a.source_id AND d.deleted_at IS NULL
          LEFT JOIN puzzle_content_revisions r
            ON a.mode <> 'playtest' AND r.id = a.source_id AND r.deleted_at IS NULL
         WHERE a.id = ${attemptId} AND a.deleted_at IS NULL
      `),
    isAttemptWithSourceRows
  );
}

export function readAttemptWithSource(
  ctx: ContentMutationCtx,
  attemptId: string
): Promise<AttemptWithSourceRow[]> {
  return readAttemptWithSourceFromTx(ctx.tx, attemptId);
}

export function resolveAttemptDefinition(
  ctx: ContentMutationCtx,
  attempt: AttemptWithSourceRow
): string {
  if (
    attempt.source_definition !== null &&
    attempt.source_document_id === attempt.puzzle_id
  ) {
    return attempt.source_definition;
  }
  if (attempt.mode !== 'playtest') {
    const edition = bundledEdition(ctx, attempt.source_id);
    if (edition !== null && edition.document_id === attempt.puzzle_id) {
      return edition.definition;
    }
  }
  throw new MutationError(
    'PUZZLE_EDITION_UNAVAILABLE',
    'This puzzle edition is unavailable. Your attempt is kept; choose another available puzzle.'
  );
}

export async function readContentAttempt(
  tx: MutationDb,
  id: string
): Promise<ContentAttempt | null> {
  const rows = await rememberRead(
    tx,
    `puzzle-content-attempt:${id}`,
    () =>
      tx.query(
        sql<ContentAttempt>`SELECT * FROM puzzle_content_attempts WHERE id = ${id} AND deleted_at IS NULL`
      ),
    isContentAttemptRows
  );
  return rows[0] ?? null;
}

export async function requireAttemptPlayer(
  ctx: MutationCtx,
  id: string
): Promise<ContentAttempt> {
  const attempt = await readContentAttempt(ctx.tx, id);
  await requireInMutation(ctx, PERMISSION.puzzlesEditAttempt, {
    puzzlePlayerId: attempt?.owner_id ?? '',
  });
  if (attempt === null)
    throw new MutationError(
      'PUZZLE_ATTEMPT_UNAVAILABLE',
      'Open one of your saved puzzle attempts.'
    );
  return attempt;
}

export async function readAttemptPosition(
  tx: MutationDb,
  attempt: ContentAttempt,
  id: string
): Promise<AttemptPosition> {
  const position = (
    await tx.query(
      sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE id = ${id} AND attempt_id = ${attempt.id} AND deleted_at IS NULL`
    )
  )[0];
  if (position === undefined)
    throw new MutationError(
      'PUZZLE_POSITION_UNAVAILABLE',
      'Open one of the kept puzzle continuations.'
    );
  return position;
}
