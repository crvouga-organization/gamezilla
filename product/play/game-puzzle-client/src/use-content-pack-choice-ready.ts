import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { decodePackDefinition } from '@product/game-puzzle-shared/content-pack';
import type { Accessor } from 'solid-js';

export function useContentPackChoiceReady(
  revisionId: Accessor<string>,
  packRevisionId: Accessor<string | null>
): Accessor<boolean> {
  const editions = createQuery(
    () => sql<{ definition: string }>`
      SELECT definition FROM puzzle_content_revisions
      WHERE id = ${packRevisionId() ?? ''} AND deleted_at IS NULL
    `
  );
  return () => {
    const pack = packRevisionId();
    if (pack === null) return true;
    if (editions.isLoading()) return false;
    return (
      (decodePackDefinition(editions.rows()[0]?.definition ?? '')?.items.filter(
        (item) => item.revisionId === revisionId()
      ).length ?? 0) === 1
    );
  };
}
