import sql, { join } from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  BUNDLED_OWNER_ID,
  starterEditions,
} from '@product/game-puzzle-shared/bundled-content';
import { contentDocuments } from '@product/game-puzzle-shared/content-publication';
import {
  type ContentDocument,
  type ContentDraftRow,
  type ContentPublication,
  type ContentRevision,
  contentDraftOf,
} from '@product/game-puzzle-shared/content-types';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { type Accessor, createMemo } from 'solid-js';

function includeMissing<T extends { readonly id: string }>(
  rows: readonly T[],
  bundled: readonly T[]
): readonly T[] {
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...bundled.filter((row) => !known.has(row.id))];
}

/** Every published pack of the game's own that is stored is here in full. */
export function packsComplete(
  publications: readonly Pick<
    ContentPublication,
    'owner_id' | 'kind' | 'status' | 'published_revision_id' | 'deleted_at'
  >[],
  revisions: readonly Pick<ContentRevision, 'id'>[]
): boolean {
  const packs = publications.filter(
    (row) =>
      row.owner_id === BUNDLED_OWNER_ID &&
      row.kind === 'pack' &&
      row.status === 'published' &&
      row.deleted_at === null
  );
  const present = new Set(revisions.map((row) => row.id));
  return (
    packs.length > 0 &&
    packs.every(({ published_revision_id: id }) => present.has(id))
  );
}

export function usePuzzlePacksLibrary(
  gameId: Accessor<string>,
  game: Accessor<PuzzlePacks>
) {
  const bundled = createMemo(() => starterEditions(gameId(), game()));
  const myId = useMyId();
  const engine = useSyncEngine();
  const documents = createQuery(
    () =>
      sql<ContentDocument>`SELECT * FROM puzzle_content_documents WHERE game_id = ${gameId()} AND owner_id = ${myId()}`
  );
  const publications = createQuery(
    () =>
      sql<ContentPublication>`SELECT * FROM puzzle_content_publications WHERE game_id = ${gameId()}`
  );
  const drafts = createQuery(
    () =>
      sql<ContentDraftRow>`SELECT d.* FROM puzzle_content_drafts d INNER JOIN puzzle_content_documents p ON p.id = d.document_id WHERE p.game_id = ${gameId()} AND d.owner_id = ${myId()} AND d.deleted_at IS NULL`
  );
  const revisions = createQuery(
    () =>
      sql<ContentRevision>`SELECT * FROM puzzle_content_revisions WHERE game_id = ${gameId()} AND deleted_at IS NULL`
  );
  const library = createMemo<PuzzlePacksLibrary>(() =>
    engine.paintReady()
      ? {
          documents: includeMissing(
            contentDocuments(documents.rows(), publications.rows()),
            bundled().documents
          ),
          drafts: drafts.rows().map(contentDraftOf),
          revisions: includeMissing(revisions.rows(), bundled().revisions),
        }
      : { documents: [], drafts: [], revisions: [] }
  );
  const isLoading = createMemo(
    () =>
      !engine.paintReady() ||
      documents.isLoading() ||
      publications.isLoading() ||
      drafts.isLoading() ||
      revisions.isLoading()
  );
  const packsStored = createMemo<boolean | undefined>((was) => {
    if (was !== undefined) return was;
    if (isLoading()) return undefined;
    return packsComplete(publications.rows(), revisions.rows());
  });
  return {
    library,
    isLoading,
    /** The device had the game's packs when the screen opened. */
    packsStored: () => packsStored() === true,
  };
}

export function useBuiltInPacksReady(
  gameId: Accessor<string>,
  ready: Accessor<boolean>,
  library: Accessor<PuzzlePacksLibrary>,
  editionIds: Accessor<readonly string[]> = () => []
): Accessor<boolean> {
  const packs = createQuery(
    () => sql<{ id: string }>`SELECT r.id
      FROM puzzle_content_publications p
      INNER JOIN puzzle_content_revisions r ON r.id = p.published_revision_id
      WHERE p.game_id = ${ready() ? gameId() : null} AND p.owner_id = ${BUNDLED_OWNER_ID}
        AND p.kind = 'pack' AND p.status = 'published'
        AND p.deleted_at IS NULL AND r.deleted_at IS NULL`
  );
  const editions = createQuery(() => {
    const ids = ready() ? [...new Set(editionIds())].sort() : [];
    if (ids.length === 0)
      return sql<{
        id: string;
      }>`SELECT id FROM puzzle_content_revisions WHERE 1 = 0`;
    return sql<{ id: string }>`SELECT id
      FROM puzzle_content_revisions
      WHERE id IN (${join(ids.map((id) => sql`${id}`))})
        AND deleted_at IS NULL`;
  });
  return createMemo(() => {
    if (!ready() || packs.isLoading()) return false;
    if (editionIds().length > 0 && editions.isLoading()) return false;
    const { documents, revisions } = library();
    if (
      packs.rows().length === 0 &&
      documents.some(
        (row) =>
          row.owner_id === BUNDLED_OWNER_ID &&
          row.kind === 'pack' &&
          row.deleted_at === null
      )
    )
      return false;
    const published = new Set(
      documents.map((row) => row.published_revision_id)
    );
    const present = new Set(revisions.map((row) => row.id));
    return (
      packs.rows().every(({ id }) => published.has(id) && present.has(id)) &&
      editions.rows().every(({ id }) => present.has(id))
    );
  });
}
