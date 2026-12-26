import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { requireDraftOf } from './content-store';
import { contentBody, contentId } from './content-types';
import { decodePackDefinition } from './puzzle-pack';
import { editPackDefinition, packEditSchema } from './puzzle-pack-edit';
import {
  readContentDocumentCached,
  readContentDraftPairCached,
  writeSavedDraft,
} from './save-content-draft-mutation';

export const editPuzzlePackMutation = defineMutation({
  name: 'editPuzzlePack',
  sealsAtWrite: true,
  args: z
    .object({
      documentId: contentId,
      parentId: contentId,
      draftId: contentId,
      edit: packEditSchema,
    })
    .strict(),
  readAhead(tx, args) {
    void readContentDocumentCached(tx, args.documentId);
    void readContentDraftPairCached(tx, args.parentId, args.draftId);
  },
  async run(ctx, args) {
    const [rawDoc, drafts, decider] = await Promise.all([
      readContentDocumentCached(ctx.tx, args.documentId),
      readContentDraftPairCached(ctx.tx, args.parentId, args.draftId),
      scopedMutationDecider(ctx),
    ]);
    const doc = await requireAuthorOfDocument(ctx, rawDoc, undefined, decider);
    const draft = requireDraftOf(doc, drafts.get(args.parentId) ?? null);
    const pack =
      doc.kind === 'pack' ? decodePackDefinition(draft.definition) : null;
    if (pack === null)
      throw new MutationError(
        'PACK_DETAILS_INVALID',
        'Open a readable pack draft before changing its puzzles.'
      );
    const edited = await editPackDefinition(ctx, doc, pack, args.edit);
    await writeSavedDraft({
      ctx,
      doc,
      parent: draft,
      existing: drafts.get(args.draftId) ?? null,
      draftId: args.draftId,
      body: { ...contentBody(draft), definition: JSON.stringify(edited) },
    });
  },
});
