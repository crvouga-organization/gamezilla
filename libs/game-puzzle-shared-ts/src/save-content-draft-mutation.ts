import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import {
  readContentDraftPair,
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { readContentDocument, requireDraftOf } from './content-store';
import type { ContentBody, ContentDraft } from './content-types';
import { contentBody, contentBodySchema, contentId } from './content-types';

function assertExistingDraftMatches(
  existing: ContentDraft,
  expected: {
    readonly documentId: string;
    readonly parentId: string;
    readonly body: ContentBody;
  }
): void {
  if (
    existing.document_id !== expected.documentId ||
    existing.parent_id !== expected.parentId ||
    JSON.stringify(contentBody(existing)) !== JSON.stringify(expected.body)
  ) {
    throw new MutationError(
      'PUZZLE_DRAFT_ID_REUSED',
      'This saved draft identity is already used. Save a new draft copy.'
    );
  }
}

export const savePuzzleContentDraftMutation = defineMutation({
  name: 'savePuzzleContentDraft',
  args: z
    .object({
      documentId: contentId,
      draftId: contentId,
      parentId: contentId,
      body: contentBodySchema,
    })
    .strict(),
  async run(ctx, args) {
    const [rawDoc, drafts, decider] = await Promise.all([
      readContentDocument(ctx.tx, args.documentId),
      readContentDraftPair(ctx.tx, args.parentId, args.draftId),
      scopedMutationDecider(ctx),
    ]);
    const doc = await requireAuthorOfDocument(ctx, rawDoc, undefined, decider);
    const parent = requireDraftOf(doc, drafts.get(args.parentId) ?? null);
    const existing = drafts.get(args.draftId) ?? null;
    if (existing !== null) {
      assertExistingDraftMatches(existing, {
        documentId: doc.id,
        parentId: args.parentId,
        body: args.body,
      });
    }
    const body = args.body;
    const evidence =
      parent.definition === body.definition ? parent.validation_solution : null;
    const [, changed] = await Promise.all([
      existing === null
        ? ctx.tx.run(sql`
      INSERT INTO puzzle_content_drafts
        (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
          validation_status, validation_issues, validation_solution)
      VALUES (${args.draftId}, ${doc.id}, ${doc.owner_id}, ${args.parentId},
        ${body.title}, ${body.description}, ${body.difficulty}, ${body.definition}, ${false},
        ${'unchecked'}, ${'[]'}, ${evidence})
    `)
        : Promise.resolve(),
      ctx.tx.run(sql`
      UPDATE puzzle_content_documents SET working_draft_id = ${args.draftId}
      WHERE id = ${doc.id} AND working_draft_id = ${args.parentId} AND deleted_at IS NULL
    `),
    ]);
    if (changed.changes === 0 && existing === null)
      await ctx.tx.run(sql`
      UPDATE puzzle_content_drafts SET conflicted = ${true} WHERE id = ${args.draftId}
    `);
  },
});
