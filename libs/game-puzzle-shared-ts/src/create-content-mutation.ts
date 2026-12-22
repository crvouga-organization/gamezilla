import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import * as z from 'zod';
import { requireAuthorOfDocument } from './content-author-access';
import type { ContentMutationCtx } from './content-store';
import {
  contentGame,
  readContentDocument,
  readContentDraft,
} from './content-store';
import {
  type ContentBody,
  type ContentDocument,
  contentBody,
  contentBodySchema,
  contentId,
} from './content-types';

type CreateContentArgs = {
  readonly documentId: string;
  readonly draftId: string;
  readonly gameId: string;
  readonly kind: 'puzzle' | 'pack';
  readonly body: ContentBody;
};

function isContentDocument(value: unknown): value is ContentDocument | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'owner_id' in value)
  );
}

function rememberDocument(
  tx: ContentMutationCtx['tx'],
  documentId: string
): Promise<ContentDocument | null> {
  return rememberRead(
    tx,
    `puzzle-content-document:${documentId}`,
    () => readContentDocument(tx, documentId),
    isContentDocument
  );
}

const REUSED_CONTENT_ID = {
  code: 'PUZZLE_CONTENT_ID_REUSED',
  message: 'This draft identity is already used. Create a new draft.',
} as const;

export const REUSED_CONTENT_IDS = {
  puzzle_content_documents_pkey: REUSED_CONTENT_ID,
  puzzle_content_drafts_pkey: REUSED_CONTENT_ID,
} as const;

async function rejectReusedContentIdentity(
  ctx: ContentMutationCtx,
  existing: ContentDocument,
  args: CreateContentArgs
): Promise<void> {
  const [, initial] = await Promise.all([
    requireAuthorOfDocument(ctx, existing),
    readContentDraft(ctx.tx, args.draftId),
  ]);
  if (
    existing.game_id === args.gameId &&
    existing.kind === args.kind &&
    initial !== null &&
    initial.document_id === existing.id &&
    initial.parent_id === null &&
    JSON.stringify(contentBody(initial)) === JSON.stringify(args.body)
  ) {
    return;
  }
  throw new MutationError(REUSED_CONTENT_ID.code, REUSED_CONTENT_ID.message);
}

async function insertCreatedContent(
  ctx: ContentMutationCtx,
  args: CreateContentArgs
): Promise<void> {
  const body = args.body;
  await finishWriteWave(
    ctx.tx,
    Promise.all([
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
    ])
  );
}

export const createPuzzleContentMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'createPuzzleContent',
    sealsAtWrite: true,
    args: z
      .object({
        documentId: contentId,
        draftId: contentId,
        gameId: z.string().min(1).max(32),
        kind: z.enum(['puzzle', 'pack']),
        body: contentBodySchema,
      })
      .strict(),
    constraintErrors: REUSED_CONTENT_IDS,
    readAhead(tx, args) {
      void rememberDocument(tx, args.documentId);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const [, existing] = await Promise.all([
        requireInMutation(ctx, PERMISSION.puzzlesCreateContent),
        rememberDocument(ctx.tx, args.documentId),
      ]);
      contentGame(ctx.puzzleContents, args.gameId);
      if (existing !== null) {
        await rejectReusedContentIdentity(ctx, existing, args);
        return;
      }
      await insertCreatedContent(ctx, args);
    },
  });
