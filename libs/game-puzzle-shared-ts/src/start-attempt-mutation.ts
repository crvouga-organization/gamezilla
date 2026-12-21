import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { readContentAttempt } from './attempt-store';
import { decodePackDefinition } from './content-pack';
import type { ContentMutationCtx, EditionWithStatus } from './content-store';
import {
  readEditionWithStatus,
  readEditionWithStatusRows,
} from './content-store';
import { type ContentRevision, contentId } from './content-types';
import { attemptStartSchema, createContentAttempt } from './create-attempt';

function requirePackChoice(
  pack: EditionWithStatus | null,
  puzzle: ContentRevision
): void {
  if (
    pack?.kind !== 'pack' ||
    pack.document_status !== 'published' ||
    pack.game_id !== puzzle.game_id ||
    (decodePackDefinition(pack.definition)?.items.filter(
      (item) =>
        item.revisionId === puzzle.id && item.puzzleId === puzzle.document_id
    ).length ?? 0) !== 1
  )
    throw new MutationError(
      'PUZZLE_UNAVAILABLE',
      'Open an available pack and choose one of its puzzles.'
    );
}

export const startPuzzleAttemptMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'startPuzzleAttempt',
    sealsAtWrite: true,
    retainRowsOnRejection: true,
    args: attemptStartSchema
      .extend({ revisionId: contentId, packRevisionId: contentId.nullable() })
      .strict(),
    readAhead(tx, args) {
      void readEditionWithStatusRows(tx, args.revisionId);
      if (args.packRevisionId !== null) {
        void readEditionWithStatusRows(tx, args.packRevisionId);
      }
      void readContentAttempt(tx, args.attemptId);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const [permissions, revision, pack, existingAttempt] = await Promise.all([
        readMutationPermissionSnapshot(ctx),
        readEditionWithStatus(ctx, args.revisionId),
        args.packRevisionId === null
          ? Promise.resolve(null)
          : readEditionWithStatus(ctx, args.packRevisionId),
        readContentAttempt(ctx.tx, args.attemptId),
      ]);
      requireInMutationSnapshot(permissions, PERMISSION.puzzlesPlay);
      if (revision?.kind !== 'puzzle')
        throw new MutationError(
          'PUZZLE_UNAVAILABLE',
          'This puzzle is not available. Choose an available puzzle.'
        );
      if (args.packRevisionId !== null) requirePackChoice(pack, revision);
      else if (revision.document_status !== 'published')
        throw new MutationError(
          'PUZZLE_UNAVAILABLE',
          'This puzzle is not available. Choose an available puzzle.'
        );
      await createContentAttempt(
        ctx,
        args,
        {
          puzzleId: revision.document_id,
          sourceId: revision.id,
          gameId: revision.game_id,
          definition: revision.definition,
          mode: 'ordinary',
          packRevisionId: args.packRevisionId,
          rulesVersion: revision.rules_version,
        },
        existingAttempt
      );
    },
  });
