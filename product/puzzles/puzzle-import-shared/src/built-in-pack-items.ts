import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';

export type BuiltInPackItem = {
  readonly id: string;
  readonly owner_id: string;
  readonly pack_revision_id: string;
  readonly puzzle_id: string;
  readonly puzzle_revision_id: string | null;
  readonly position: number;
};

export function builtInPackItems(
  pack: ContentRevision
): readonly BuiltInPackItem[] {
  const items = decodePackDefinition(pack.definition)?.items ?? [];
  return items.map((item, position) => ({
    id: `${pack.id}:${position}`,
    owner_id: pack.owner_id,
    pack_revision_id: pack.id,
    puzzle_id: item.puzzleId,
    puzzle_revision_id: item.revisionId,
    position,
  }));
}
