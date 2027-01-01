import type { PuzzlePacksClient } from '@product/puzzle-draft-client/puzzle-packs-client';

export type DraftPlayableClient = {
  readonly authoring?: Pick<
    NonNullable<PuzzlePacksClient['authoring']>,
    'editable' | 'readable'
  >;
  readonly Preview?: PuzzlePacksClient['Preview'];
};

export function contentDraftAccess(
  client: DraftPlayableClient,
  definition: string
) {
  const editable = client.authoring?.editable?.(definition) !== false;
  const playable =
    editable && client.authoring?.readable?.(definition) !== false;
  const previewable = editable && (client.Preview !== undefined || playable);
  return { editable, playable, previewable };
}

export function contentDraftPlayable(
  client: DraftPlayableClient,
  definition: string
): boolean {
  return contentDraftAccess(client, definition).playable;
}

export function contentDraftPreviewable(
  client: DraftPlayableClient,
  definition: string
): boolean {
  return contentDraftAccess(client, definition).previewable;
}
