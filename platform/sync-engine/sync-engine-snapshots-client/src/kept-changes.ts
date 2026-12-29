import type { SqlClient } from '@platform/sql-client-shared/interface';
import { type ServerDemand, serverAlwaysNeeded } from './server-demand';
import { readPendingNames } from './stored-mutation-rows';

export type KeptChangesOptions = {
  readonly db: SqlClient;
  readonly clientId: () => string;
  readonly serverDemand?: ServerDemand | undefined;
  readonly staysWithOwner?: ((name: string) => Promise<boolean>) | undefined;
};

export type KeptChanges = Pick<ServerDemand, 'isNeeded' | 'onNeeded'> & {
  readonly keepsAll: () => Promise<boolean>;
};

export function createKeptChanges(options: KeptChangesOptions): KeptChanges {
  const demand = options.serverDemand ?? serverAlwaysNeeded();
  return {
    isNeeded: demand.isNeeded,
    onNeeded: demand.onNeeded,
    async keepsAll() {
      const names = await readPendingNames(options.db, options.clientId());
      for (const name of names) {
        if ((await options.staysWithOwner?.(name)) === true) continue;
        demand.need(`change:${name}`);
        return false;
      }
      return !demand.isNeeded();
    },
  };
}
