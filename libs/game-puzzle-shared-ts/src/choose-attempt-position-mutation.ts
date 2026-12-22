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
import * as z from 'zod';
import { readContentAttempt } from './attempt-store';
import type { AttemptPosition } from './attempt-types';
import { contentId } from './content-types';
import { saveAttemptPosition } from './save-attempt-position';

function isAttemptPositionRows(value: unknown): value is AttemptPosition[] {
  return Array.isArray(value);
}

function readContinuationPositions(
  tx: MutationDb,
  args: {
    readonly positionId: string;
    readonly expectedPositionId: string;
    readonly continuationId: string;
  }
): Promise<AttemptPosition[]> {
  return rememberRead(
    tx,
    `puzzle-continuation-positions:${args.positionId}:${args.expectedPositionId}:${args.continuationId}`,
    () =>
      tx.query(
        sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE id IN (${args.positionId}, ${args.expectedPositionId}, ${args.continuationId})`
      ),
    isAttemptPositionRows
  );
}

export const choosePuzzleContinuationMutation = defineMutation({
  name: 'choosePuzzleContinuation',
  retainRowsOnRejection: true,
  args: z
    .object({
      attemptId: contentId,
      expectedPositionId: contentId,
      positionId: contentId,
      continuationId: contentId,
    })
    .strict(),
  readAhead(tx, args) {
    void readContentAttempt(tx, args.attemptId).catch(() => undefined);
    void readContinuationPositions(tx, args);
  },
  async run(ctx, args) {
    const [attempt, permissions, positions] = await Promise.all([
      readContentAttempt(ctx.tx, args.attemptId),
      readMutationPermissionSnapshot(ctx),
      readContinuationPositions(ctx.tx, args),
    ]);
    requireInMutationSnapshot(permissions, PERMISSION.puzzlesEditAttempt, {
      puzzlePlayerId: attempt?.owner_id ?? '',
    });
    if (attempt === null)
      throw new MutationError(
        'PUZZLE_ATTEMPT_UNAVAILABLE',
        'Open one of your saved puzzle attempts.'
      );
    const activePosition = (id: string): AttemptPosition => {
      const found = positions.find(
        (row) =>
          row.id === id &&
          row.attempt_id === attempt.id &&
          row.deleted_at === null
      );
      if (found === undefined)
        throw new MutationError(
          'PUZZLE_POSITION_UNAVAILABLE',
          'Open one of the kept puzzle continuations.'
        );
      return found;
    };
    const chosen = activePosition(args.positionId);
    activePosition(args.expectedPositionId);
    await saveAttemptPosition(ctx, {
      attempt,
      positionId: args.continuationId,
      parentId: args.expectedPositionId,
      history: chosen.history,
      onConflict: 'refuse',
      existingPosition:
        positions.find((row) => row.id === args.continuationId) ?? null,
    });
  },
});
