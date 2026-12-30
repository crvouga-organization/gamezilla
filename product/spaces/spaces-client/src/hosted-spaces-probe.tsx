import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { SpaceProbe } from './space-probe';

export function HostedSpacesProbe(): JSX.Element {
  const myId = useMyId();
  const spaces = createQuery(
    () => sql<{ readonly id: string }>`
    SELECT id FROM spaces
    WHERE stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL
      AND (host_member_id = ${myId()} OR host_account_id = ${myId()})
    ORDER BY created_at ASC, id ASC
  `
  );
  return (
    <SpaceProbe known={!spaces.isLoading()} testId={Handles.spacesHostedProbe}>
      {spaces
        .rows()
        .map((row) => row.id)
        .join('\n')}
    </SpaceProbe>
  );
}
