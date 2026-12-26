import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  type AttemptLibrary,
  newestFirst,
  projectAttemptPosition,
} from '@product/game-puzzle-shared/attempt-library';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import {
  BUNDLED_OWNER_ID,
  isBundledContent,
} from '@product/game-puzzle-shared/bundled-content';
import type {
  ContentRevision,
  PackDefinition,
} from '@product/game-puzzle-shared/content-types';
import {
  indexedPackProgress,
  indexPacks,
  type PackIndex,
  type PackPuzzleProgress,
  packDefinition,
} from '@product/game-puzzle-shared/puzzle-pack-progress';
import {
  discoverContent,
  type PuzzlePacksLibrary,
} from '@product/game-puzzle-shared/puzzle-packs-library';

function byCodeUnit(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function shippedPacks(
  content: PuzzlePacksLibrary,
  gameId: string
): readonly ContentRevision[] {
  const publishedAt = new Map(
    content.documents.map((doc) => [doc.id, doc.published_at ?? ''])
  );
  return discoverContent(content, gameId)
    .filter(
      (edition) =>
        edition.kind === 'pack' &&
        edition.owner_id === BUNDLED_OWNER_ID &&
        edition.game_id === gameId &&
        isBundledContent(edition.id)
    )
    .sort(
      (a, b) =>
        byCodeUnit(
          publishedAt.get(a.document_id) ?? '',
          publishedAt.get(b.document_id) ?? ''
        ) || byCodeUnit(a.id, b.id)
    );
}

export type ShippedPackItem = {
  readonly pack: ContentRevision;
  readonly item: Readonly<PackDefinition['items'][number]>;
};

export function* shippedPackItems(
  packs: readonly ContentRevision[]
): Generator<ShippedPackItem> {
  for (const pack of packs) {
    const items = packDefinition(pack)?.items ?? [];
    for (const item of items) yield { pack, item };
  }
}

export function matchesPackItem(
  choice: ShippedPackItem,
  puzzle: ContentRevision | undefined,
  game: PuzzlePacks
): puzzle is ContentRevision {
  const { pack, item } = choice;
  return (
    puzzle !== undefined &&
    puzzle.kind === 'puzzle' &&
    puzzle.document_id === item.puzzleId &&
    puzzle.game_id === pack.game_id &&
    puzzle.owner_id === BUNDLED_OWNER_ID &&
    puzzle.deleted_at === null &&
    puzzle.rules_version === game.rulesVersion
  );
}

export function nextPackAfter(args: {
  readonly content: PuzzlePacksLibrary;
  readonly play: AttemptLibrary;
  readonly gameId: string;
  readonly packRevisionId: string;
}): ContentRevision | null {
  const packs = shippedPacks(args.content, args.gameId);
  const index = indexPacks(args.content, args.play);
  const at = packs.findIndex((pack) => pack.id === args.packRevisionId);
  const after = [...packs.slice(at + 1), ...packs.slice(0, Math.max(at, 0))];
  return (
    after.find((pack) => {
      const progress = indexedPackProgress(index, pack.id);
      return progress !== null && progress.total > 0 && !progress.complete;
    }) ?? null
  );
}

function solvedBoard(
  index: PackIndex,
  attempt: ContentAttempt,
  game: PuzzlePacks,
  definition: string
) {
  const position = index.positions.get(attempt.current_position_id);
  return (
    position && projectAttemptPosition({ position, game, definition })?.complete
  );
}

export function recentPackPuzzle(
  packs: readonly ContentRevision[],
  index: PackIndex,
  game: PuzzlePacks
) {
  let recent:
    | {
        packId: string;
        puzzle: ContentRevision;
        attempt: ContentAttempt;
      }
    | undefined;
  const played = packs.filter((pack) => index.byPack.has(pack.id));
  for (const choice of shippedPackItems(played)) {
    const id = choice.item.revisionId;
    if (!id || index.completed.has(id)) continue;
    const packId = choice.pack.id;
    const attempt = index.byPack.get(packId)?.get(id);
    if (!attempt || (recent && newestFirst(attempt, recent.attempt) >= 0))
      continue;
    const puzzle = index.revisions.get(id);
    if (
      attempt.puzzle_id !== choice.item.puzzleId ||
      !matchesPackItem(choice, puzzle, game)
    )
      continue;
    if (solvedBoard(index, attempt, game, puzzle.definition)) continue;
    recent = { packId, puzzle, attempt };
  }
  return recent;
}

export function packSegments(pack: {
  items: readonly Pick<PackPuzzleProgress, 'status' | 'revisionId'>[];
  total: number;
  next: Pick<PackPuzzleProgress, 'revisionId'> | null;
}) {
  if (pack.items.length !== pack.total) return undefined;
  return pack.items.map((item) =>
    item.status === 'completed'
      ? ('done' as const)
      : item.revisionId === pack.next?.revisionId
        ? ('current' as const)
        : ('open' as const)
  );
}
