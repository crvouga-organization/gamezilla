import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import type { Accessor } from 'solid-js';

type SpaceRow = { readonly id: string };

export function useHostedSpaceId(myId: Accessor<string>): {
  readonly id: Accessor<string | null>;
  readonly ready: Accessor<boolean>;
} {
  const { rows, isLoading } = createQuery(
    () => sql<SpaceRow>`
      SELECT id FROM spaces
      WHERE stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL
        AND (host_account_id = ${myId()} OR host_member_id = ${myId()})
      ORDER BY created_at DESC, id ASC
      LIMIT 1
    `
  );
  return { id: () => rows()[0]?.id ?? null, ready: () => !isLoading() };
}
