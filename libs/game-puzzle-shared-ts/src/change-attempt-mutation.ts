import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  type MutationDb,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import * as z from 'zod';
import { attemptActiveMs } from './attempt-clock';
import { recordAttemptCompletion } from './attempt-completion';
import { advanceAttemptHistory, currentAttemptState } from './attempt-history';
import {
  type AttemptWithSourceRow,
  readAttemptWithSourceFromTx,
  resolveAttemptDefinition,
} from './attempt-store';
import {
  type AttemptPosition,
  attemptCommandSchema,
  decodeAttemptHistory,
} from './attempt-types';
import type { ContentMutationCtx } from './content-store';
import { contentGame } from './content-store';
import { contentId } from './content-types';
import { requireAttemptRules } from './create-attempt';
import { saveAttemptPosition } from './save-attempt-position';

function readPositionPair(
  tx: MutationDb,
  parentId: string,
  positionId: string
): Promise<AttemptPosition[]> {
  return tx.query(
    sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE id IN (${parentId}, ${positionId})`
  );
}

function isAttemptWithSourceRows(
  value: unknown
): value is AttemptWithSourceRow[] {
  return Array.isArray(value);
}

function isAttemptPositionRows(value: unknown): value is AttemptPosition[] {
  return Array.isArray(value);
}

function attemptSourceKey(attemptId: string): string {
  return `puzzle-attempt-with-source:${attemptId}`;
}

function positionPairKey(parentId: string, positionId: string): string {
  return `puzzle-attempt-positions:${parentId}:${positionId}`;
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
    rememberRead(
      ctx.tx,
      attemptSourceKey(args.attemptId),
      () => readAttemptWithSourceFromTx(ctx.tx, args.attemptId),
      isAttemptWithSourceRows
    ),
    readMutationPermissionSnapshot(ctx),
    rememberRead(
      ctx.tx,
      positionPairKey(args.parentId, args.positionId),
      () => readPositionPair(ctx.tx, args.parentId, args.positionId),
      isAttemptPositionRows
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

const changeAttemptArgs = z
  .object({
    attemptId: contentId,
    parentId: contentId,
    positionId: contentId,
    command: attemptCommandSchema,
  })
  .strict();

function readChangeAttemptAhead(
  tx: MutationDb,
  args: z.infer<typeof changeAttemptArgs>
): void {
  void rememberRead(
    tx,
    attemptSourceKey(args.attemptId),
    () => readAttemptWithSourceFromTx(tx, args.attemptId),
    isAttemptWithSourceRows
  );
  void rememberRead(
    tx,
    positionPairKey(args.parentId, args.positionId),
    () => readPositionPair(tx, args.parentId, args.positionId),
    isAttemptPositionRows
  );
}

export const changePuzzleAttemptMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'changePuzzleAttempt',
    sealsAtWrite: true,
    retainRowsOnRejection: true,
    args: changeAttemptArgs,
    readAhead: readChangeAttemptAhead,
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
      const activeMs = attemptActiveMs(attempt, ctx.env.now().getTime());
      await saveAttemptPosition(ctx, {
        attempt,
        activeMs,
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
            activeMs,
          }),
      });
    },
  });
