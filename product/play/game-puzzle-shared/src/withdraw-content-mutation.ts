import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import * as z from 'zod';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { contentId } from './content-types';
import { readContentDocumentCached } from './save-content-draft-mutation';

export const withdrawPuzzleContentMutation = defineMutation({
  name: 'withdrawPuzzleContent',
  args: z.object({ documentId: contentId }).strict(),
  async run(ctx, args) {
    const [rawDoc, decider] = await Promise.all([
      readContentDocumentCached(ctx.tx, args.documentId),
      scopedMutationDecider(ctx),
    ]);
    const doc = await requireAuthorOfDocument(
      ctx,
      rawDoc,
      PERMISSION.puzzlesPublishContent,
      decider
    );
    await Promise.all([
      ctx.tx.run(sql`
        UPDATE puzzle_content_documents SET status = ${'withdrawn'}
        WHERE id = ${doc.id} AND deleted_at IS NULL
      `),
      ctx.tx.run(sql`
        UPDATE puzzle_content_publications SET status = ${'withdrawn'}
        WHERE id = ${doc.id} AND deleted_at IS NULL
      `),
    ]);
  },
});
