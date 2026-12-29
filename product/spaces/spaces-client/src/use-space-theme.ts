import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  drawRegion,
  queryRegion,
} from '@platform/sync-engine-client/query-region';
import type { MembershipTheme } from '@product/permissions-shared/membership-themes';
import { spaceTheme } from '@product/spaces-shared/space-theme-query';
import { type Accessor, createMemo } from 'solid-js';

export function useSpaceTheme(
  spaceId: Accessor<string>
): Accessor<MembershipTheme> {
  const read = createQuery(spaceTheme, () => ({ spaceId: spaceId() }));
  const fallback = (): MembershipTheme => 'default';
  return createMemo(() =>
    drawRegion(
      queryRegion(read(), ({ theme }) => theme),
      {
        reading: fallback,
        notDownloaded: fallback,
        denied: fallback,
        ready: ({ values, notice }) => (notice === null ? values : fallback()),
      }
    )
  );
}
