import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationCtx,
  MutationDb,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { isBundledContent, starterEditions } from './bundled-content';
import type {
  ContentDocument,
  ContentDraft,
  ContentDraftRow,
  ContentRevision,
} from './content-types';
import { contentDraftOf } from './content-types';

export type ContentMutationCtx = MutationCtx & {
  readonly puzzleContents: PuzzleContentCatalog;
};

export function contentGame(
  catalog: PuzzleContentCatalog,
  id: string
): PuzzleContent {
  const game = catalog.byId(id);
  if (game === undefined)
    throw new MutationError(
      'PUZZLE_GAME_UNAVAILABLE',
      'Choose a game that offers puzzle creation.'
    );
  return game;
}

export async function readContentDocument(
  tx: MutationDb,
  id: string
): Promise<ContentDocument | null> {
  const rows = await tx.query(sql<ContentDocument>`
    SELECT d.id, d.owner_id, d.game_id, d.kind, d.working_draft_id,
           d.published_revision_id, d.publication_count, d.status,
           p.published_at, d.deleted_at
      FROM puzzle_content_documents d
      LEFT JOIN puzzle_content_publications p ON p.id = d.id AND p.deleted_at IS NULL
     WHERE d.id = ${id} AND d.deleted_at IS NULL
    UNION ALL
    SELECT p.id, p.owner_id, p.game_id, p.kind, NULL,
           p.published_revision_id, p.publication_count, p.status,
           p.published_at, p.deleted_at
      FROM puzzle_content_publications p
     WHERE p.id = ${id} AND p.deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM puzzle_content_documents d WHERE d.id = p.id AND d.deleted_at IS NULL
       )
  `);
  return rows[0] ?? null;
}

export async function requireContentAuthor(
  ctx: MutationCtx,
  id: string,
  permission:
    | typeof PERMISSION.puzzlesEditContent
    | typeof PERMISSION.puzzlesPublishContent
    | typeof PERMISSION.puzzlesPlaytestContent = PERMISSION.puzzlesEditContent
): Promise<ContentDocument & { readonly working_draft_id: string }> {
  const doc = await readContentDocument(ctx.tx, id);
  await requireInMutation(ctx, permission, {
    puzzleOwnerId: doc?.owner_id ?? '',
  });
  if (doc === null)
    throw new MutationError(
      'PUZZLE_CONTENT_UNAVAILABLE',
      'This puzzle or pack is unavailable. Return to your drafts.'
    );
  if (doc.working_draft_id === null)
    throw new MutationError(
      'PUZZLE_DRAFT_UNAVAILABLE',
      'Reconnect and open one of your saved draft copies.'
    );
  return { ...doc, working_draft_id: doc.working_draft_id };
}

export async function readContentDraft(
  tx: MutationDb,
  id: string
): Promise<ContentDraft | null> {
  const rows = await tx.query(
    sql<ContentDraftRow>`SELECT * FROM puzzle_content_drafts WHERE id = ${id} AND deleted_at IS NULL`
  );
  const row = rows[0];
  return row === undefined ? null : contentDraftOf(row);
}

export async function readContentRevision(
  tx: MutationDb,
  id: string
): Promise<ContentRevision | null> {
  const rows = await tx.query(
    sql<ContentRevision>`SELECT * FROM puzzle_content_revisions WHERE id = ${id} AND deleted_at IS NULL`
  );
  return rows[0] ?? null;
}

function localEditions(ctx: ContentMutationCtx, id: string) {
  if (ctx.env.serverNow || !isBundledContent(id)) return undefined;
  const gameId = id.split(':')[1];
  if (!gameId) return undefined;
  const game = ctx.puzzleContents.byId(gameId);
  return game && starterEditions(gameId, game);
}

export function bundledEdition(
  ctx: ContentMutationCtx,
  id: string
): ContentRevision | null {
  return localEditions(ctx, id)?.revisions.find((row) => row.id === id) ?? null;
}

export async function readEdition(
  ctx: ContentMutationCtx,
  id: string
): Promise<ContentRevision | null> {
  return (await readContentRevision(ctx.tx, id)) ?? bundledEdition(ctx, id);
}

export async function readEditionDocument(
  ctx: ContentMutationCtx,
  id: string
): Promise<ContentDocument | null> {
  return (
    (await readContentDocument(ctx.tx, id)) ??
    localEditions(ctx, id)?.documents.find((row) => row.id === id) ??
    null
  );
}

export function requireDraftOf(
  doc: ContentDocument,
  draft: ContentDraft | null
): ContentDraft {
  if (draft === null || draft.document_id !== doc.id)
    throw new MutationError(
      'PUZZLE_DRAFT_UNAVAILABLE',
      'This saved draft is unavailable. Open one of your kept draft copies.'
    );
  return draft;
}
