import sql from '@pkgs/sql-root-shared-ts/sql';
import { isCoalescedLocalWrite } from '@pkgs/sync-engine-shared-ts/coalesced-local-write';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import {
  readContentDraftPair,
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { readContentDocument, requireDraftOf } from './content-store';
import type { ContentDocument, ContentDraft } from './content-types';
import { contentBody, contentId } from './content-types';

function assertExistingChoiceMatches(
  existing: ContentDraft,
  docId: string,
  expectedDraftId: string,
  chosen: ContentDraft
): void {
  if (
    existing.document_id !== docId ||
    existing.parent_id !== expectedDraftId ||
    existing.conflicted ||
    JSON.stringify(contentBody(existing)) !==
      JSON.stringify(contentBody(chosen))
  ) {
    throw new MutationError(
      'PUZZLE_DRAFT_ID_REUSED',
      'This saved copy identity is already used. Choose the kept draft again.'
    );
  }
}

async function writeChosenDraft(
  ctx: MutationCtx,
  input: {
    readonly doc: ContentDocument;
    readonly chosen: ContentDraft;
    readonly existing: ContentDraft | null;
    readonly expectedDraftId: string;
    readonly draftId: string;
  }
): Promise<void> {
  const { doc, chosen, existing, expectedDraftId, draftId } = input;
  const updateDoc = ctx.tx.run(sql`
    UPDATE puzzle_content_documents SET working_draft_id = ${draftId}
    WHERE id = ${doc.id} AND working_draft_id = ${expectedDraftId} AND deleted_at IS NULL
  `);
  if (existing !== null) {
    await updateDoc;
    return;
  }
  const insertDraft = () =>
    ctx.tx.run(sql`
      INSERT INTO puzzle_content_drafts
        (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
          validation_status, validation_issues, validation_solution)
      VALUES (${draftId}, ${doc.id}, ${doc.owner_id}, ${expectedDraftId},
        ${chosen.title}, ${chosen.description}, ${chosen.difficulty}, ${chosen.definition}, ${false},
        ${chosen.validation_status}, ${chosen.validation_issues}, ${chosen.validation_solution})
    `);
  if (ctx.env.serverNow === undefined && isCoalescedLocalWrite(ctx.tx)) {
    await Promise.all([updateDoc, insertDraft()]);
    return;
  }
  const changed = await updateDoc;
  if (changed.changes === 0)
    throw new MutationError(
      'PUZZLE_DRAFT_CHANGED',
      'Your working draft changed. Open the kept copies and choose again.'
    );
  await insertDraft();
}

export const choosePuzzleContentDraftMutation = defineMutation({
  name: 'choosePuzzleContentDraft',
  args: z
    .object({
      documentId: contentId,
      chosenDraftId: contentId,
      expectedDraftId: contentId,
      draftId: contentId,
    })
    .strict(),
  async run(ctx, args) {
    const [rawDoc, drafts, decider] = await Promise.all([
      readContentDocument(ctx.tx, args.documentId),
      readContentDraftPair(ctx.tx, args.chosenDraftId, args.draftId),
      scopedMutationDecider(ctx),
    ]);
    const doc = await requireAuthorOfDocument(ctx, rawDoc, undefined, decider);
    const chosen = requireDraftOf(doc, drafts.get(args.chosenDraftId) ?? null);
    const existing = drafts.get(args.draftId) ?? null;
    if (existing !== null) {
      assertExistingChoiceMatches(
        existing,
        doc.id,
        args.expectedDraftId,
        chosen
      );
    } else if (doc.working_draft_id !== args.expectedDraftId) {
      throw new MutationError(
        'PUZZLE_DRAFT_CHANGED',
        'Your working draft changed. Open the kept copies and choose again.'
      );
    }
    await writeChosenDraft(ctx, {
      doc,
      chosen,
      existing,
      expectedDraftId: args.expectedDraftId,
      draftId: args.draftId,
    });
  },
});
