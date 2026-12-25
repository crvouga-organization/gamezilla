import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { liveHostedSpacesCountSql } from '@product/spaces-shared/hosted-spaces-sql';
import { type Accessor, createMemo } from 'solid-js';

export function useHostedSpaceCount(): {
  readonly count: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
} {
  const myId = useMyId();
  const query = createQuery(() =>
    liveHostedSpacesCountSql({ memberId: myId(), exceptSpaceId: null })
  );
  return {
    count: createMemo(() => Number(query.rows()[0]?.hosted ?? 0)),
    isLoading: query.isLoading,
  };
}
