import sql from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import * as z from 'zod';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { encodeContentEvidence } from './content-evidence';
import type { ContentMutationCtx } from './content-store';
import { contentGame, readContentDraft, requireDraftOf } from './content-store';
import { type ContentDraft, contentId } from './content-types';
import { validateContentDraft } from './content-validation';
import { readContentDocumentCached } from './save-content-draft-mutation';

function isContentDraft(value: unknown): value is ContentDraft | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'document_id' in value)
  );
}

function readContentDraftCached(
  tx: MutationDb,
  draftId: string
): Promise<ContentDraft | null> {
  return rememberRead(
    tx,
    `puzzle-content-draft:${draftId}`,
    () => readContentDraft(tx, draftId),
    isContentDraft
  );
}

export const validatePuzzleContentDraftMutation = (
  puzzlePacksCatalog: PuzzlePacksCatalog
) =>
  defineMutation({
    name: 'validatePuzzleContentDraft',
    sealsAtWrite: true,
    args: z
      .object({
        documentId: contentId,
        draftId: contentId,
        playtestAttemptId: contentId.optional(),
      })
      .strict(),
    readAhead(tx, args) {
      void readContentDocumentCached(tx, args.documentId);
      void readContentDraftCached(tx, args.draftId);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzlePacksCatalog };
      const [rawDoc, rawDraft, decider] = await Promise.all([
        readContentDocumentCached(ctx.tx, args.documentId),
        readContentDraftCached(ctx.tx, args.draftId),
        scopedMutationDecider(ctx),
      ]);
      const doc = await requireAuthorOfDocument(
        ctx,
        rawDoc,
        undefined,
        decider
      );
      const draft = requireDraftOf(doc, rawDraft);
      const { validation, evidence } = await validateContentDraft(
        ctx,
        doc,
        draft,
        args.playtestAttemptId
      );
      const game = contentGame(ctx.puzzlePacksCatalog, doc.game_id);
      const kept = !validation.valid
        ? null
        : evidence === null
          ? draft.validation_solution
          : encodeContentEvidence(game, evidence);
      const update = ctx.tx.run(sql`
    UPDATE puzzle_content_drafts
    SET validation_status = ${validation.valid ? 'valid' : 'invalid'},
        validation_issues = ${JSON.stringify(validation.valid ? [] : validation.issues)},
        validation_solution = ${kept}
    WHERE id = ${draft.id}
  `);
      await (doc.owner_id === ctx.env.actorId
        ? finishWriteWave(ctx.tx, update)
        : update);
    },
  });
