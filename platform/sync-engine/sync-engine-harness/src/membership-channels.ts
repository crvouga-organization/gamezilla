import type { SqlClient } from '@platform/sql-client-shared/interface';

import type { QueryChannelsCtx } from '@platform/sync-engine-shared/queries-types';

export function createHarnessMembershipChannels(args: {
  readonly db: SqlClient;
  readonly actorId: string;
}): {
  readonly getChannelsCtx: () => QueryChannelsCtx;
  readonly onBindTopicRefresh: (refresh: () => void) => void;
} {
  void args.db;
  return {
    onBindTopicRefresh: () => {},
    getChannelsCtx: () => ({
      actorId: args.actorId,
    }),
  };
}
