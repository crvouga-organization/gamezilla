import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { type Accessor, createMemo } from 'solid-js';

import { stoppedHostedSpaceIdsSql } from './my-live-space-seat-sql';

export function useStoppedSpaceIds(): {
  readonly spaceIds: Accessor<readonly string[]>;
  readonly isLoading: Accessor<boolean>;
} {
  const memberId = useMyId();
  const enabled = createMemo(() => memberId().length > 0);
  const query = createQuery(() =>
    stoppedHostedSpaceIdsSql({ memberId: memberId() })
  );
  return {
    spaceIds: createMemo(() =>
      enabled() ? query.rows().map((row) => row.id) : []
    ),
    isLoading: createMemo(() => enabled() && query.isLoading()),
  };
}
