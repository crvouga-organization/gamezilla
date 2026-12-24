import { requireGrantDecision } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import * as z from 'zod';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { decodePackDefinition } from './content-pack';
import type { ContentMutationCtx } from './content-store';
import { contentGame, requireDraftOf } from './content-store';
import { contentBody, contentBodySchema, contentId } from './content-types';
import {
  createPuzzleContentMutation,
  REUSED_CONTENT_IDS,
} from './create-content-mutation';
import {
  readContentDocumentCached,
  readContentDraftPairCached,
  writeSavedDraft,
} from './save-content-draft-mutation';

async function insertPackPuzzleAndDraft(input: {
  readonly ctx: ContentMutationCtx;
  readonly doc: {
    readonly id: string;
    readonly owner_id: string;
    readonly game_id: string;
    readonly working_draft_id: string | null;
  };
  readonly draft: Parameters<typeof writeSavedDraft>[0]['parent'];
  readonly existingPackDraft: Parameters<typeof writeSavedDraft>[0]['existing'];
  readonly packDraftId: string;
  readonly puzzleId: string;
  readonly puzzleDraftId: string;
  readonly puzzleBody: z.infer<typeof contentBodySchema>;
  readonly updatedPackBody: z.infer<typeof contentBodySchema>;
}): Promise<void> {
  const { ctx, doc, puzzleBody } = input;
  await Promise.all([
    ctx.tx.run(sql`
      INSERT INTO puzzle_content_documents
        (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
      VALUES (${input.puzzleId}, ${ctx.env.actorId}, ${doc.game_id}, ${'puzzle'}, ${input.puzzleDraftId}, ${null}, ${0}, ${'draft'})
    `),
    ctx.tx.run(sql`
      INSERT INTO puzzle_content_drafts
        (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
          validation_status, validation_issues, validation_solution)
      VALUES (${input.puzzleDraftId}, ${input.puzzleId}, ${ctx.env.actorId}, ${null},
        ${puzzleBody.title}, ${puzzleBody.description}, ${puzzleBody.difficulty}, ${puzzleBody.definition}, ${false},
        ${'unchecked'}, ${'[]'}, ${null})
    `),
    writeSavedDraft({
      ctx,
      doc,
      parent: input.draft,
      existing: input.existingPackDraft,
      draftId: input.packDraftId,
      body: input.updatedPackBody,
    }),
  ]);
}

function requirePackForNewPuzzle(
  doc: { readonly kind: string },
  draft: Parameters<typeof writeSavedDraft>[0]['parent'],
  puzzleId: string
) {
  const pack =
    doc.kind === 'pack' ? decodePackDefinition(draft.definition) : null;
  if (pack === null)
    throw new MutationError(
      'PACK_DETAILS_INVALID',
      'Open a readable pack draft before creating a puzzle.'
    );
  if (pack.items.some((item) => item.puzzleId === puzzleId))
    throw new MutationError(
      'PACK_DUPLICATE_PUZZLE',
      'That puzzle is already in the pack.'
    );
  return {
    ...contentBody(draft),
    definition: JSON.stringify({
      items: [...pack.items, { puzzleId, revisionId: null }],
    }),
  };
}

async function runCreatePuzzleFromPack(
  ctx: ContentMutationCtx,
  args: {
    readonly packId: string;
    readonly parentId: string;
    readonly packDraftId: string;
    readonly puzzleId: string;
    readonly puzzleDraftId: string;
    readonly body: z.infer<typeof contentBodySchema>;
  }
): Promise<void> {
  const [rawPack, packDrafts, existingPuzzle, decider] = await Promise.all([
    readContentDocumentCached(ctx.tx, args.packId),
    readContentDraftPairCached(ctx.tx, args.parentId, args.packDraftId),
    readContentDocumentCached(ctx.tx, args.puzzleId),
    scopedMutationDecider(ctx),
  ]);
  const doc = await requireAuthorOfDocument(ctx, rawPack, undefined, decider);
  const draft = requireDraftOf(doc, packDrafts.get(args.parentId) ?? null);
  const updatedPackBody = requirePackForNewPuzzle(doc, draft, args.puzzleId);
  const existingPackDraft = packDrafts.get(args.packDraftId) ?? null;
  if (existingPuzzle !== null) {
    await createPuzzleContentMutation(ctx.puzzleContents).run(ctx, {
      documentId: args.puzzleId,
      draftId: args.puzzleDraftId,
      gameId: doc.game_id,
      kind: 'puzzle',
      body: args.body,
    });
    await writeSavedDraft({
      ctx,
      doc,
      parent: draft,
      existing: existingPackDraft,
      draftId: args.packDraftId,
      body: updatedPackBody,
    });
    return;
  }
  requireGrantDecision(
    PERMISSION.puzzlesCreateContent,
    decider(PERMISSION.puzzlesCreateContent)
  );
  contentGame(ctx.puzzleContents, doc.game_id);
  await insertPackPuzzleAndDraft({
    ctx,
    doc,
    draft,
    existingPackDraft,
    packDraftId: args.packDraftId,
    puzzleId: args.puzzleId,
    puzzleDraftId: args.puzzleDraftId,
    puzzleBody: args.body,
    updatedPackBody,
  });
}

export const createPuzzleFromPackMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'createPuzzleFromPack',
    args: z
      .object({
        packId: contentId,
        parentId: contentId,
        packDraftId: contentId,
        puzzleId: contentId,
        puzzleDraftId: contentId,
        body: contentBodySchema,
      })
      .strict(),
    constraintErrors: REUSED_CONTENT_IDS,
    run: (baseCtx, args) =>
      runCreatePuzzleFromPack({ ...baseCtx, puzzleContents }, args),
  });
