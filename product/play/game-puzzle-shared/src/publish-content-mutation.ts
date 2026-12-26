import sql from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationDb,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { storedText } from '@product/moderation-shared/user-written';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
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
import {
  decodePackDefinition,
  PACK_REFERENCE_CHUNK_SIZE,
  resolvePackDraft,
  writePackReferences,
} from './puzzle-pack';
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

function isContentRevision(value: unknown): value is ContentRevision | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'edition' in value)
  );
}

function readPublishDraftCached(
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

function readPublishRevisionCached(
  tx: MutationDb,
  draftId: string
): Promise<ContentRevision | null> {
  return rememberRead(
    tx,
    `puzzle-content-revision:${draftId}`,
    () => readContentRevision(tx, draftId),
    isContentRevision
  );
}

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
  const writes: Promise<unknown>[] = [
    writeContentPublication(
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
    ),
  ];
  if (syntheticAt !== null) {
    writes.push(scheduleSyntheticPublicationExpiry(ctx, doc.id, syntheticAt));
  }
  await Promise.all(writes);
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
  if (ctx.env.serverNow === undefined && ctx.env.coalescedLocalWrite === true) {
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
  const writes: Promise<unknown>[] = [
    writeContentRevision(ctx.tx, publication),
    writePublicHead(ctx, doc, draft.id, edition),
  ];
  let sealsWrite = doc.owner_id === ctx.env.actorId;
  if (doc.kind === 'pack') {
    writes.push(writePackReferences(ctx.tx, doc, definition));
    const pack = decodePackDefinition(definition);
    if (pack !== null && pack.items.length > PACK_REFERENCE_CHUNK_SIZE) {
      sealsWrite = false;
    }
  }
  const pending = Promise.all(writes);
  await (sealsWrite ? finishWriteWave(ctx.tx, pending) : pending);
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

function draftAlreadyPublished(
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
  puzzlePacksCatalog: PuzzlePacksCatalog
) =>
  defineMutation({
    name: 'publishPuzzleContent',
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
      void readPublishDraftCached(tx, args.draftId);
      void readPublishRevisionCached(tx, args.draftId);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzlePacksCatalog };
      const [rawDoc, rawDraft, existingRevision, decider] = await Promise.all([
        readContentDocumentCached(ctx.tx, args.documentId),
        readPublishDraftCached(ctx.tx, args.draftId),
        readPublishRevisionCached(ctx.tx, args.draftId),
        scopedMutationDecider(ctx),
      ]);
      const doc = await requireAuthorOfDocument(
        ctx,
        rawDoc,
        PERMISSION.puzzlesPublishContent,
        decider
      );
      if (draftAlreadyPublished(doc, existingRevision)) return;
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
        ctx.puzzlePacksCatalog,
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
