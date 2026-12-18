import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import * as z from 'zod';
import { recordAttemptCompletion } from './attempt-completion';
import { advanceAttemptHistory, currentAttemptState } from './attempt-history';
import {
  type AttemptPosition,
  attemptCommandSchema,
  type ContentAttempt,
  decodeAttemptHistory,
} from './attempt-types';
import type { ContentMutationCtx } from './content-store';
import { bundledEdition, contentGame } from './content-store';
import { contentId } from './content-types';
import { requireAttemptRules } from './create-attempt';
import { saveAttemptPosition } from './save-attempt-position';

type AttemptWithSourceRow = ContentAttempt & {
  readonly source_document_id: string | null;
  readonly source_definition: string | null;
};

function readAttemptWithSource(
  ctx: ContentMutationCtx,
  attemptId: string
): Promise<AttemptWithSourceRow[]> {
  return ctx.tx.query(sql<AttemptWithSourceRow>`
    SELECT a.id, a.owner_id, a.puzzle_id, a.source_id, a.game_id, a.mode,
           a.pack_revision_id, a.current_position_id, a.activity_order,
           a.rules_version, a.deleted_at, a.updated_at,
           CASE WHEN a.mode = 'playtest' THEN d.document_id ELSE r.document_id END AS source_document_id,
           CASE WHEN a.mode = 'playtest' THEN d.definition ELSE r.definition END AS source_definition
      FROM puzzle_content_attempts a
      LEFT JOIN puzzle_content_drafts d
        ON a.mode = 'playtest' AND d.id = a.source_id AND d.deleted_at IS NULL
      LEFT JOIN puzzle_content_revisions r
        ON a.mode <> 'playtest' AND r.id = a.source_id AND r.deleted_at IS NULL
     WHERE a.id = ${attemptId} AND a.deleted_at IS NULL
  `);
}

function resolveAttemptDefinition(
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

async function loadChangeAttemptInputs(
  ctx: ContentMutationCtx,
  args: {
    readonly attemptId: string;
    readonly parentId: string;
    readonly positionId: string;
  }
) {
  const [attemptRows, permissions, positionRows] = await Promise.all([
    readAttemptWithSource(ctx, args.attemptId),
    readMutationPermissionSnapshot(ctx),
    ctx.tx.query(
      sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE id IN (${args.parentId}, ${args.positionId})`
    ),
  ]);
  const attempt = attemptRows[0] ?? null;
  requireInMutationSnapshot(permissions, PERMISSION.puzzlesEditAttempt, {
    puzzlePlayerId: attempt?.owner_id ?? '',
  });
  if (attempt === null)
    throw new MutationError(
      'PUZZLE_ATTEMPT_UNAVAILABLE',
      'Open one of your saved puzzle attempts.'
    );
  const parent = positionRows.find(
    (row) =>
      row.id === args.parentId &&
      row.attempt_id === args.attemptId &&
      row.deleted_at === null
  );
  if (parent === undefined)
    throw new MutationError(
      'PUZZLE_POSITION_UNAVAILABLE',
      'Open one of the kept puzzle continuations.'
    );
  const history = decodeAttemptHistory(parent.history);
  if (history === null)
    throw new MutationError(
      'PUZZLE_POSITION_INVALID',
      'Open another kept continuation. This one stays saved.'
    );
  return {
    attempt,
    definition: resolveAttemptDefinition(ctx, attempt),
    parent,
    history,
    existingPosition:
      positionRows.find((row) => row.id === args.positionId) ?? null,
  };
}

export const changePuzzleAttemptMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'changePuzzleAttempt',
    retainRowsOnRejection: true,
    args: z
      .object({
        attemptId: contentId,
        parentId: contentId,
        positionId: contentId,
        command: attemptCommandSchema,
      })
      .strict(),
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const { attempt, definition, parent, history, existingPosition } =
        await loadChangeAttemptInputs(ctx, args);
      const game = contentGame(ctx.puzzleContents, attempt.game_id);
      requireAttemptRules(game, attempt.rules_version);
      const next = advanceAttemptHistory({
        game,
        definition,
        history,
        command: args.command,
      });
      const state = currentAttemptState(next);
      const validation = game.rules.validateState(definition, state);
      if (!validation.valid)
        throw new MutationError(
          'PUZZLE_POSITION_INVALID',
          validation.issues[0]?.message ?? 'Choose another kept position.'
        );
      await saveAttemptPosition(ctx, {
        attempt,
        positionId: args.positionId,
        parentId: parent.id,
        history: JSON.stringify(next),
        onConflict: 'keep',
        existingPosition,
        afterWrite: () =>
          recordAttemptCompletion(ctx, {
            attempt,
            positionId: args.positionId,
            game,
            definition,
            state,
            hintsUsed: next.hintsUsed ?? 0,
          }),
      });
    },
  });
