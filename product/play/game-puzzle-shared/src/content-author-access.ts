import sql from '@platform/sql-shared/sql';
import type {
  MutationCtx,
  MutationDb,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  type ScopedDecider,
  scopedDeciderForActor,
} from '@product/permissions-shared/decide-for-actor';
import {
  requireGrantDecision,
  requireInMutation,
} from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type {
  ContentDocument,
  ContentDraft,
  ContentDraftRow,
} from './content-types';
import { contentDraftOf } from './content-types';

export type ContentAuthorPermission =
  | typeof PERMISSION.puzzlesEditContent
  | typeof PERMISSION.puzzlesPublishContent
  | typeof PERMISSION.puzzlesPlaytestContent;

export function scopedMutationDecider(
  ctx: MutationCtx
): Promise<ScopedDecider> {
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  return scopedDeciderForActor(ctx.tx, {
    identity: ctx.env,
    nowMs,
    clientAtMs: Math.min(ctx.env.now().getTime(), nowMs),
  });
}

export async function requireAuthorOfDocument(
  ctx: MutationCtx,
  doc: ContentDocument | null,
  permission: ContentAuthorPermission = PERMISSION.puzzlesEditContent,
  decider?: ScopedDecider
): Promise<ContentDocument & { readonly working_draft_id: string }> {
  if (decider === undefined) {
    await requireInMutation(ctx, permission, {
      puzzleOwnerId: doc?.owner_id ?? '',
    });
  } else {
    requireGrantDecision(
      permission,
      decider(permission, { puzzleOwnerId: doc?.owner_id ?? '' })
    );
  }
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

export async function readContentDraftPair(
  tx: MutationDb,
  firstId: string,
  secondId: string
): Promise<ReadonlyMap<string, ContentDraft>> {
  const byId = new Map<string, ContentDraft>();
  const rows = await tx.query(
    sql<ContentDraftRow>`SELECT * FROM puzzle_content_drafts WHERE id IN (${firstId}, ${secondId}) AND deleted_at IS NULL`
  );
  for (const row of rows) byId.set(row.id, contentDraftOf(row));
  return byId;
}
