import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import * as z from 'zod';
import { requireAuthorOfDocument } from './content-author-access';
import type { ContentMutationCtx } from './content-store';
import {
  contentGame,
  readContentDocument,
  readContentDraft,
} from './content-store';
import { contentBody, contentBodySchema, contentId } from './content-types';

export const createPuzzleContentMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'createPuzzleContent',
    args: z
      .object({
        documentId: contentId,
        draftId: contentId,
        gameId: z.string().min(1).max(32),
        kind: z.enum(['puzzle', 'pack']),
        body: contentBodySchema,
      })
      .strict(),
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const [, existing] = await Promise.all([
        requireInMutation(ctx, PERMISSION.puzzlesCreateContent),
        readContentDocument(ctx.tx, args.documentId),
      ]);
      contentGame(ctx.puzzleContents, args.gameId);
      if (existing !== null) {
        const [, initial] = await Promise.all([
          requireAuthorOfDocument(ctx, existing),
          readContentDraft(ctx.tx, args.draftId),
        ]);
        if (
          existing.game_id !== args.gameId ||
          existing.kind !== args.kind ||
          initial === null ||
          initial.document_id !== existing.id ||
          initial.parent_id !== null ||
          JSON.stringify(contentBody(initial)) !== JSON.stringify(args.body)
        )
          throw new MutationError(
            'PUZZLE_CONTENT_ID_REUSED',
            'This draft identity is already used. Create a new draft.'
          );
        return;
      }
      const body = args.body;
      await Promise.all([
        ctx.tx.run(sql`
    INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
    VALUES (${args.documentId}, ${ctx.env.actorId}, ${args.gameId}, ${args.kind}, ${args.draftId}, ${null}, ${0}, ${'draft'})
  `),
        ctx.tx.run(sql`
    INSERT INTO puzzle_content_drafts
      (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
        validation_status, validation_issues, validation_solution)
    VALUES (${args.draftId}, ${args.documentId}, ${ctx.env.actorId}, ${null},
      ${body.title}, ${body.description}, ${body.difficulty}, ${body.definition}, ${false},
      ${'unchecked'}, ${'[]'}, ${null})
  `),
      ]);
    },
  });
