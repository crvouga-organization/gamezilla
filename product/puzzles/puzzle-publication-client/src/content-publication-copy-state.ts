import type { MutationFeedback } from '@platform/sync-engine-snapshots-client/mutation-status';
import type {
  ContentDocument,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';

export type ContentPublicationCopyState =
  | { readonly kind: 'draft' }
  | { readonly kind: 'reading' }
  | { readonly kind: 'pending'; readonly connection: 'online' | 'offline' }
  | { readonly kind: 'edition'; readonly current: boolean };

export function contentPublicationCopyState(input: {
  readonly document: Pick<
    ContentDocument,
    'id' | 'published_revision_id' | 'status'
  >;
  readonly draftId: string;
  readonly dirty: boolean;
  readonly feedback: MutationFeedback | null | undefined;
  readonly revisions: readonly Pick<
    ContentRevision,
    'id' | 'document_id' | 'deleted_at'
  >[];
  readonly online: boolean;
}): ContentPublicationCopyState {
  if (input.dirty) return { kind: 'draft' };
  if (input.feedback === undefined) return { kind: 'reading' };
  if (input.feedback?.status === 'pending')
    return { kind: 'pending', connection: input.online ? 'online' : 'offline' };
  if (input.feedback?.status === 'rejected') return { kind: 'draft' };
  const edition = input.revisions.some(
    (entry) =>
      entry.id === input.draftId &&
      entry.document_id === input.document.id &&
      entry.deleted_at === null
  );
  if (!edition) return { kind: 'draft' };
  return {
    kind: 'edition',
    current:
      input.document.status === 'published' &&
      input.document.published_revision_id === input.draftId,
  };
}
