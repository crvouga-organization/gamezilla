import { storedText } from '@libs/moderation-shared-ts/user-written';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { isCoalescedLocalWrite } from '@pkgs/sync-engine-shared-ts/coalesced-local-write';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  type MutationDb,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import * as z from 'zod';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { resolvePackDraft, writePackReferences } from './content-pack';
import {
  scheduleSyntheticPublicationExpiry,
  syntheticPublicationAt,
  writeContentPublication,
} from './content-publication';
import type { ContentMutationCtx } from './content-store';
import {
  contentGame,
  readContentDocument,
  readContentDraft,
  readContentRevision,
  requireDraftOf,
} from './content-store';
import {
  type ContentDocument,
  type ContentDraft,
  type ContentRevision,
  contentId,
} from './content-types';
import { validateContentDraft } from './content-validation';

async function requirePublishableDraft(
  ctx: ContentMutationCtx,
  doc: ContentDocument,
  rawDraft: ContentDraft | null,
  playtestAttemptId: string | undefined
): Promise<ContentDraft> {
  const draft = requireDraftOf(doc, rawDraft);
  const { validation } = await validateContentDraft(
    ctx,
    doc,
    draft,
    playtestAttemptId
  );
  if (!validation.valid)
    throw new MutationError(
      'PUZZLE_PUBLICATION_INVALID',
      validation.issues[0]?.message ?? 'Correct the draft before publication.',
      { issues: validation.issues }
    );
  return draft;
}

async function writeContentRevision(
  tx: MutationDb,
  edition: {
    readonly doc: ContentDocument;
    readonly draft: ContentDraft;
    readonly edition: number;
    readonly definition: string;
    readonly rulesVersion: number;
  }
): Promise<void> {
  const { doc, draft, definition, rulesVersion } = edition;
  await tx.run(sql`
    INSERT INTO puzzle_content_revisions
      (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
    VALUES (${draft.id}, ${doc.id}, ${doc.owner_id}, ${doc.game_id}, ${doc.kind}, ${edition.edition},
      ${storedText(draft.title).trim()}, ${draft.description}, ${draft.difficulty}, ${definition}, ${rulesVersion})
    ON CONFLICT (id) DO UPDATE SET
      edition = excluded.edition, title = excluded.title,
      description = excluded.description, difficulty = excluded.difficulty,
      definition = excluded.definition, rules_version = excluded.rules_version, deleted_at = NULL
    WHERE puzzle_content_revisions.document_id = excluded.document_id
  `);
}

async function writePublicHead(
  ctx: ContentMutationCtx,
  doc: ContentDocument,
  revisionId: string,
  edition: number
): Promise<void> {
  const syntheticAt = syntheticPublicationAt(ctx.env);
  await writeContentPublication(
    ctx.tx,
    {
      id: doc.id,
      owner_id: doc.owner_id,
      game_id: doc.game_id,
      kind: doc.kind,
      published_revision_id: revisionId,
      publication_count: edition,
      status: 'published',
      published_at: ctx.env.now().toISOString(),
      deleted_at: null,
    },
    syntheticAt
  );
  if (syntheticAt !== null)
    await scheduleSyntheticPublicationExpiry(ctx, doc.id, syntheticAt);
}

async function claimPublicationEdition(
  ctx: ContentMutationCtx,
  doc: ContentDocument,
  draft: ContentDraft,
  edition: number
): Promise<boolean> {
  const update = ctx.tx.run(sql`
    UPDATE puzzle_content_documents
    SET published_revision_id = ${draft.id}, publication_count = ${edition}, status = ${'published'}
    WHERE id = ${doc.id} AND working_draft_id = ${draft.id}
      AND publication_count = ${doc.publication_count} AND deleted_at IS NULL
  `);
  if (ctx.env.serverNow === undefined && isCoalescedLocalWrite(ctx.tx)) {
    await update;
    return true;
  }
  const changed = await update;
  if (changed.changes > 0) return true;
  const latest = await readContentDocument(ctx.tx, doc.id);
  if (
    latest !== null &&
    latest.deleted_at === null &&
    latest.status === 'published' &&
    latest.published_revision_id === draft.id
  )
    return false;
  throw new MutationError(
    'PUZZLE_DRAFT_CHANGED',
    'Your working draft changed. Review your kept draft copies before publishing.'
  );
}

async function writePublishedRecords(
  ctx: ContentMutationCtx,
  publication: {
    readonly doc: ContentDocument;
    readonly draft: ContentDraft;
    readonly edition: number;
    readonly definition: string;
    readonly rulesVersion: number;
  }
): Promise<void> {
  const { doc, draft, edition, definition } = publication;
  await Promise.all([
    writeContentRevision(ctx.tx, publication),
    doc.kind === 'pack'
      ? writePackReferences(ctx.tx, doc, definition)
      : Promise.resolve(),
    writePublicHead(ctx, doc, draft.id, edition),
  ]);
}

function assertPublishableWorkingDraft(
  doc: ContentDocument,
  draftId: string
): void {
  if (doc.working_draft_id !== draftId)
    throw new MutationError(
      'PUZZLE_DRAFT_CHANGED',
      'Your working draft changed. Open the kept copies and publish the one you choose.'
    );
}

function isDraftAlreadyPublished(
  doc: ContentDocument,
  existing: ContentRevision | null
): boolean {
  if (existing === null) return false;
  if (existing.document_id !== doc.id)
    throw new MutationError(
      'PUZZLE_EDITION_ID_REUSED',
      'Choose a saved draft belonging to this puzzle.'
    );
  return (
    existing.deleted_at === null && doc.publication_count >= existing.edition
  );
}

export const publishPuzzleContentMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'publishPuzzleContent',
    args: z
      .object({
        documentId: contentId,
        draftId: contentId,
        playtestAttemptId: contentId.optional(),
      })
      .strict(),
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const [rawDoc, existingRevision, rawDraft, decider] = await Promise.all([
        readContentDocument(ctx.tx, args.documentId),
        readContentRevision(ctx.tx, args.draftId),
        readContentDraft(ctx.tx, args.draftId),
        scopedMutationDecider(ctx),
      ]);
      const doc = await requireAuthorOfDocument(
        ctx,
        rawDoc,
        PERMISSION.puzzlesPublishContent,
        decider
      );
      if (isDraftAlreadyPublished(doc, existingRevision)) return;
      assertPublishableWorkingDraft(doc, args.draftId);
      const draft = await requirePublishableDraft(
        ctx,
        doc,
        rawDraft,
        args.playtestAttemptId
      );
      const definition =
        doc.kind === 'pack'
          ? await resolvePackDraft(ctx.tx, draft.definition)
          : draft.definition;
      const rulesVersion = contentGame(
        ctx.puzzleContents,
        doc.game_id
      ).rulesVersion;
      const edition = doc.publication_count + 1;
      if (!(await claimPublicationEdition(ctx, doc, draft, edition))) return;
      await writePublishedRecords(ctx, {
        doc,
        draft,
        edition,
        definition,
        rulesVersion,
      });
    },
  });
