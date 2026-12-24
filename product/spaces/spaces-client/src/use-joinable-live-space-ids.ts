import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyDeviceId, useMyId } from '@product/auth-client/use-current-user';
import { type Accessor, createMemo } from 'solid-js';

import { sharedLiveSpaceIdsSql } from './my-live-space-seat-sql';

export function useJoinableLiveSpaceIds(): {
  readonly spaceIds: Accessor<readonly string[]>;
  readonly hostedIds: Accessor<ReadonlySet<string>>;
  readonly isLoading: Accessor<boolean>;
} {
  const memberId = useMyId();
  const deviceId = useMyDeviceId();
  const enabled = createMemo(() => memberId().length > 0);
  const query = createQuery(() =>
    sharedLiveSpaceIdsSql({ memberId: memberId(), deviceId: deviceId() })
  );
  const spaceIds = createMemo(() =>
    enabled() ? query.rows().map((r) => r.id) : []
  );
  const loading = createMemo(() => enabled() && query.isLoading());
  return {
    spaceIds,
    hostedIds: createMemo(
      () =>
        new Set(
          query
            .rows()
            .filter((row) => row.hosted_by_viewer === 1)
            .map((row) => row.id)
        )
    ),
    isLoading: loading,
  };
}
