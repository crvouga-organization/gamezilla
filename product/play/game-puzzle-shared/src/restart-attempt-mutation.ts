import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  readAttemptWithSource,
  readAttemptWithSourceFromTx,
  readContentAttempt,
  resolveAttemptDefinition,
} from './attempt-store';
import type { ContentMutationCtx } from './content-store';
import { contentId } from './content-types';
import {
  attemptStartSchema,
  createContentAttempt,
  REUSED_ATTEMPT_IDS,
} from './create-attempt';

export const restartPuzzleAttemptMutation = (
  puzzlePacksCatalog: PuzzlePacksCatalog
) =>
  defineMutation({
    name: 'restartPuzzleAttempt',
    concerns: 'owner',
    sealsAtWrite: true,
    retainRowsOnRejection: true,
    args: attemptStartSchema.extend({ earlierAttemptId: contentId }).strict(),
    constraintErrors: REUSED_ATTEMPT_IDS,
    readAhead(tx, args) {
      void readAttemptWithSourceFromTx(tx, args.earlierAttemptId);
      void readContentAttempt(tx, args.attemptId).catch(() => undefined);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzlePacksCatalog };
      const [earlierRows, permissions, existingAttempt] = await Promise.all([
        readAttemptWithSource(ctx, args.earlierAttemptId),
        readMutationPermissionSnapshot(ctx),
        readContentAttempt(ctx.tx, args.attemptId),
      ]);
      const earlier = earlierRows[0] ?? null;
      requireInMutationSnapshot(permissions, PERMISSION.puzzlesEditAttempt, {
        puzzlePlayerId: earlier?.owner_id ?? '',
      });
      if (earlier === null)
        throw new MutationError(
          'PUZZLE_ATTEMPT_UNAVAILABLE',
          'Open one of your saved puzzle attempts.'
        );
      const definition = resolveAttemptDefinition(ctx, earlier);
      await createContentAttempt(
        ctx,
        args,
        {
          puzzleId: earlier.puzzle_id,
          sourceId: earlier.source_id,
          gameId: earlier.game_id,
          definition,
          mode: earlier.mode,
          packRevisionId: earlier.pack_revision_id,
          rulesVersion: earlier.rules_version,
        },
        { existing: existingAttempt }
      );
    },
  });
