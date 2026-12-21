import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  type MutationCtx,
  type MutationDb,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import * as z from 'zod';
import {
  readContentDraftPair,
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import { readContentDocument, requireDraftOf } from './content-store';
import type {
  ContentBody,
  ContentDocument,
  ContentDraft,
} from './content-types';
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

function isContentDocument(value: unknown): value is ContentDocument | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'owner_id' in value)
  );
}

function isDraftPair(
  value: unknown
): value is ReadonlyMap<string, ContentDraft> {
  return value instanceof Map;
}

function documentKey(id: string): string {
  return `puzzle-content-document:${id}`;
}

function draftPairKey(parentId: string, draftId: string): string {
  return `puzzle-content-draft-pair:${parentId}:${draftId}`;
}

export function readContentDocumentCached(
  tx: MutationDb,
  documentId: string
): Promise<ContentDocument | null> {
  return rememberRead(
    tx,
    documentKey(documentId),
    () => readContentDocument(tx, documentId),
    isContentDocument
  );
}

export function readContentDraftPairCached(
  tx: MutationDb,
  parentId: string,
  draftId: string
): Promise<ReadonlyMap<string, ContentDraft>> {
  return rememberRead(
    tx,
    draftPairKey(parentId, draftId),
    () => readContentDraftPair(tx, parentId, draftId),
    isDraftPair
  );
}

function queueDraftSaveWrites(input: {
  readonly ctx: MutationCtx;
  readonly draftId: string;
  readonly parentId: string;
  readonly doc: { readonly id: string; readonly owner_id: string };
  readonly body: ContentBody;
  readonly evidence: string | null;
  readonly insert: boolean;
}): Promise<unknown>[] {
  const { ctx, draftId, parentId, doc, body, evidence, insert } = input;
  const writes: Promise<unknown>[] = [];
  if (insert) {
    writes.push(
      ctx.tx.run(sql`
      INSERT INTO puzzle_content_drafts
        (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
          validation_status, validation_issues, validation_solution)
      VALUES (${draftId}, ${doc.id}, ${doc.owner_id}, ${parentId},
        ${body.title}, ${body.description}, ${body.difficulty}, ${body.definition}, ${false},
        ${'unchecked'}, ${'[]'}, ${evidence})
    `)
    );
  }
  writes.push(
    ctx.tx.run(sql`
      UPDATE puzzle_content_documents SET working_draft_id = ${draftId}
      WHERE id = ${doc.id} AND working_draft_id = ${parentId} AND deleted_at IS NULL
    `)
  );
  if (insert) {
    writes.push(
      ctx.tx.run(sql`
      UPDATE puzzle_content_drafts SET conflicted = ${true}
      WHERE id = ${draftId}
        AND NOT EXISTS (
          SELECT 1 FROM puzzle_content_documents
          WHERE id = ${doc.id}
            AND working_draft_id = ${draftId}
            AND deleted_at IS NULL
        )
    `)
    );
  }
  return writes;
}

export async function writeSavedDraft(input: {
  readonly ctx: MutationCtx;
  readonly doc: { readonly id: string; readonly owner_id: string };
  readonly parent: ContentDraft;
  readonly existing: ContentDraft | null;
  readonly draftId: string;
  readonly body: ContentBody;
}): Promise<void> {
  const { ctx, doc, parent, existing, draftId, body } = input;
  if (existing !== null) {
    assertExistingDraftMatches(existing, {
      documentId: doc.id,
      parentId: parent.id,
      body,
    });
  }
  const evidence =
    parent.definition === body.definition ? parent.validation_solution : null;
  const writes = Promise.all(
    queueDraftSaveWrites({
      ctx,
      draftId,
      parentId: parent.id,
      doc,
      body,
      evidence,
      insert: existing === null,
    })
  );
  await (doc.owner_id === ctx.env.actorId
    ? finishWriteWave(ctx.tx, writes)
    : writes);
}

export const savePuzzleContentDraftMutation = defineMutation({
  name: 'savePuzzleContentDraft',
  sealsAtWrite: true,
  args: z
    .object({
      documentId: contentId,
      draftId: contentId,
      parentId: contentId,
      body: contentBodySchema,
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
    const parent = requireDraftOf(doc, drafts.get(args.parentId) ?? null);
    const existing = drafts.get(args.draftId) ?? null;
    await writeSavedDraft({
      ctx,
      doc,
      parent,
      existing,
      draftId: args.draftId,
      body: args.body,
    });
  },
});
