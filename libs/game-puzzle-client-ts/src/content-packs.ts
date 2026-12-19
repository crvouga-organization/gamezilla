import {
  type AttemptLibrary,
  chooseAttemptOpening,
} from '@libs/game-puzzle-shared-ts/attempt-library';
import { isBundledContent } from '@libs/game-puzzle-shared-ts/bundled-content';
import {
  type ContentLibrary,
  discoverContent,
} from '@libs/game-puzzle-shared-ts/content-library';
import { decodePackDefinition } from '@libs/game-puzzle-shared-ts/content-pack';
import type { ContentRevision } from '@libs/game-puzzle-shared-ts/content-types';
import {
  type PackPuzzleProgress,
  packProgress,
} from '@libs/game-puzzle-shared-ts/pack-progress';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';

function byCodeUnit(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function shippedPacks(
  content: ContentLibrary,
  gameId: string
): readonly ContentRevision[] {
  const publishedAt = new Map(
    content.documents.map((doc) => [doc.id, doc.published_at ?? ''])
  );
  return discoverContent(content, gameId)
    .filter(
      (edition) => edition.kind === 'pack' && isBundledContent(edition.id)
    )
    .sort(
      (a, b) =>
        byCodeUnit(
          publishedAt.get(a.document_id) ?? '',
          publishedAt.get(b.document_id) ?? ''
        ) || byCodeUnit(a.id, b.id)
    );
}

export function nextPackAfter(args: {
  readonly content: ContentLibrary;
  readonly play: AttemptLibrary;
  readonly gameId: string;
  readonly packRevisionId: string;
}): ContentRevision | null {
  const packs = shippedPacks(args.content, args.gameId);
  const at = packs.findIndex((pack) => pack.id === args.packRevisionId);
  const after = [...packs.slice(at + 1), ...packs.slice(0, Math.max(at, 0))];
  return (
    after.find((pack) => {
      const progress = packProgress({
        content: args.content,
        play: args.play,
        packRevisionId: pack.id,
      });
      return progress !== null && progress.total > 0 && !progress.complete;
    }) ?? null
  );
}

function belongsToPack(
  pack: ContentRevision,
  puzzle: ContentRevision,
  attempt: AttemptLibrary['attempts'][number]
) {
  return (
    puzzle.kind === 'puzzle' &&
    puzzle.deleted_at === null &&
    puzzle.game_id === pack.game_id &&
    attempt.game_id === pack.game_id &&
    attempt.puzzle_id === puzzle.document_id &&
    puzzle.rules_version === attempt.rules_version &&
    decodePackDefinition(pack.definition)?.items.some(
      (item) =>
        item.revisionId === puzzle.id && item.puzzleId === puzzle.document_id
    )
  );
}

export function currentAttempt(
  attempt: AttemptLibrary['attempts'][number],
  owner: string,
  game: PuzzleContent
) {
  return (
    attempt.owner_id === owner &&
    attempt.deleted_at === null &&
    attempt.mode === 'ordinary' &&
    attempt.rules_version === game.rulesVersion
  );
}

export function recentPackPuzzle(args: {
  packs: readonly ContentRevision[];
  play: AttemptLibrary;
  content: ContentLibrary;
  game: PuzzleContent;
  owner: string;
}) {
  const { packs, play, content, game, owner } = args;
  if (!play.attempts.length) return undefined;
  const credited = new Set(
    play.completions.map((row) => row.puzzle_revision_id)
  );
  const editions = new Map(content.revisions.map((row) => [row.id, row]));
  for (const attempt of play.attempts) {
    if (
      !currentAttempt(attempt, owner, game) ||
      credited.has(attempt.source_id)
    )
      continue;
    const pack = packs.find((entry) => entry.id === attempt.pack_revision_id);
    const puzzle = editions.get(attempt.source_id);
    if (!pack || !puzzle || !belongsToPack(pack, puzzle, attempt)) continue;
    const opening = chooseAttemptOpening({
      content,
      play,
      game,
      revisionId: puzzle.id,
      packRevisionId: pack.id,
    });
    if (opening.kind === 'resume' && opening.attemptId === attempt.id)
      return { packId: pack.id, puzzle };
  }
  return undefined;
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
