import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { readContentAttempt } from './attempt-store';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import type { ContentMutationCtx } from './content-store';
import {
  contentGame,
  readContentDocument,
  readContentDraft,
  requireDraftOf,
} from './content-store';
import { contentId } from './content-types';
import { attemptStartSchema, createContentAttempt } from './create-attempt';

export const startPuzzlePlaytestMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'startPuzzlePlaytest',
    retainRowsOnRejection: true,
    args: attemptStartSchema
      .extend({ documentId: contentId, draftId: contentId })
      .strict(),
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const [rawDoc, rawDraft, existingAttempt, decider] = await Promise.all([
        readContentDocument(ctx.tx, args.documentId),
        readContentDraft(ctx.tx, args.draftId),
        readContentAttempt(ctx.tx, args.attemptId),
        scopedMutationDecider(ctx),
      ]);
      const doc = await requireAuthorOfDocument(
        ctx,
        rawDoc,
        PERMISSION.puzzlesPlaytestContent,
        decider
      );
      const draft = requireDraftOf(doc, rawDraft);
      await createContentAttempt(
        ctx,
        args,
        {
          puzzleId: doc.id,
          sourceId: draft.id,
          gameId: doc.game_id,
          definition: draft.definition,
          mode: 'playtest',
          packRevisionId: null,
          rulesVersion: contentGame(ctx.puzzleContents, doc.game_id)
            .rulesVersion,
        },
        existingAttempt
      );
    },
  });
