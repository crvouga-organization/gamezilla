import type {
  BundledPuzzle,
  BundledPuzzlePack,
  PuzzlePacks,
} from '@platform/turn-game-shared/game-puzzle-packs';
import { markWritten } from '@product/moderation-shared/user-written';
import type { ContentDocument, ContentRevision } from './content-types';

export const BUNDLED_OWNER_ID = 'bundled';
export const BUNDLED_PUBLISHED_EPOCH_MS = Date.UTC(2026, 0, 1);
const PREFIX = 'bundled:';

function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

type Shipped = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly definition: string;
};

function editionOf(input: {
  readonly gameId: string;
  readonly game: Pick<PuzzlePacks, 'rulesVersion'>;
  readonly kind: 'puzzle' | 'pack';
  readonly shipped: Shipped;
  readonly publishedAt: string | null;
}): { document: ContentDocument; revision: ContentRevision } {
  const { gameId, game, kind, shipped, publishedAt } = input;
  const documentId = bundledDocumentId(gameId, shipped.id);
  const revisionId = `${documentId}:${fingerprint(
    JSON.stringify([shipped, game.rulesVersion])
  )}`;
  return {
    document: {
      id: documentId,
      owner_id: BUNDLED_OWNER_ID,
      game_id: gameId,
      kind,
      working_draft_id: null,
      published_revision_id: revisionId,
      publication_count: 1,
      status: 'published',
      published_at: publishedAt,
      deleted_at: null,
    },
    revision: {
      id: revisionId,
      document_id: documentId,
      owner_id: BUNDLED_OWNER_ID,
      game_id: gameId,
      kind,
      edition: 1,
      title: markWritten('puzzleTitle', shipped.title),
      description: markWritten('puzzleDescription', shipped.description),
      difficulty: shipped.difficulty,
      definition: shipped.definition,
      rules_version: game.rulesVersion,
      deleted_at: null,
    },
  };
}

function packEditions(
  gameId: string,
  game: Pick<PuzzlePacks, 'rulesVersion'>,
  pack: BundledPuzzlePack,
  ordinal: number
) {
  const publishedAt = new Date(
    BUNDLED_PUBLISHED_EPOCH_MS + ordinal
  ).toISOString();
  const puzzles = pack.puzzles.map((puzzle: BundledPuzzle) =>
    editionOf({
      gameId,
      game,
      kind: 'puzzle',
      shipped: puzzle,
      publishedAt,
    })
  );
  const definition = JSON.stringify({
    items: puzzles.map((entry) => ({
      puzzleId: entry.document.id,
      revisionId: entry.revision.id,
    })),
  });
  return [
    editionOf({
      gameId,
      game,
      kind: 'pack',
      shipped: {
        ...pack,
        difficulty: '',
        definition,
      },
      publishedAt,
    }),
    ...puzzles,
  ];
}

export type BuiltInEditions = {
  readonly documents: readonly ContentDocument[];
  readonly revisions: readonly ContentRevision[];
};

export function builtInEditions(
  gameId: string,
  game: Pick<PuzzlePacks, 'rulesVersion'>,
  packs: readonly BundledPuzzlePack[]
): BuiltInEditions {
  const editions = packs.flatMap((pack, ordinal) =>
    packEditions(gameId, game, pack, ordinal)
  );
  return {
    documents: editions.map((entry) => entry.document),
    revisions: editions.map((entry) => entry.revision),
  };
}

export function starterEditions(
  gameId: string,
  game: PuzzlePacks
): BuiltInEditions {
  return builtInEditions(gameId, game, game.starterPacks ?? []);
}

export function bundledDocumentId(gameId: string, puzzleId: string): string {
  return `${PREFIX}${gameId}:${puzzleId}`;
}

export function bundledPuzzleId(
  gameId: string,
  documentId: string
): string | null {
  const start = bundledDocumentId(gameId, '');
  return documentId.startsWith(start) ? documentId.slice(start.length) : null;
}

export function isBundledContent(id: string): boolean {
  return id.startsWith(PREFIX);
}

export function bundledGameId(id: string): string | null {
  if (!isBundledContent(id)) return null;
  return id.slice(PREFIX.length).split(':', 1)[0] ?? null;
}

export function bundledIdPattern(gameId: string): string {
  return `${PREFIX}${gameId}:%`;
}
