import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  drawRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import { useServerIsNeeded } from '@product/app-env-client/server-need';
import type { AppearanceTheme } from '@product/permissions-shared/appearance-themes';
import { spaceTheme } from '@product/spaces-shared/space-queries';
import { type Accessor, createMemo } from 'solid-js';

export function useSpaceTheme(
  spaceId: Accessor<string>
): Accessor<AppearanceTheme> {
  const serverIsNeeded = useServerIsNeeded();
  const selected = createQuery(
    () => sql<{ readonly id: string }>`
      SELECT id FROM spaces WHERE id = ${spaceId()} AND deleted_at IS NULL
        AND theme_host_id IS NOT NULL AND stopped_at IS NULL AND ended_at IS NULL
    `
  );
  const needsTheme = createMemo(
    () =>
      serverIsNeeded() && !selected.isLoading() && selected.rows().length > 0
  );
  const query = createMemo(() =>
    needsTheme()
      ? createQuery(spaceTheme, () => ({ spaceId: spaceId() }))
      : null
  );
  const fallback = (): AppearanceTheme => 'default';
  return createMemo(() => {
    const read = query();
    if (read === null) return fallback();
    return drawRegion(
      queryRegion(read(), ({ theme }) => theme),
      {
        reading: fallback,
        notDownloaded: fallback,
        denied: fallback,
        ready: ({ values, notice }) => (notice === null ? values : fallback()),
      }
    );
  });
}
