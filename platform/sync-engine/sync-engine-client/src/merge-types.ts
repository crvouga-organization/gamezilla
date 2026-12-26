import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  EntityTables,
  MergeTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type { MutationRegistrySource } from './framework-options';
import type { Held } from './scope-progress';
import type { TableChangeBus } from './table-change-bus';

export type MergeFullInput = {
  readonly scopeHash: string;
  readonly queryName?: string;
  readonly checkpoint: string;
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows?: boolean;
  readonly hash: string;
  readonly tables: MergeTables;
  readonly isCurrent?: () => boolean;
  readonly onRebasedPending?: () => void;
  readonly mergePhase?: 'apply' | 'finish';
  readonly rowOffset?: number;
  readonly rowLimit?: number;
};

export type LocalMergeInput = Omit<MergeFullInput, 'tables'> & {
  readonly tables: EntityTables;
};

export type MergeApplierDeps = {
  readonly db: SqlClient;
  readonly registry: MutationRegistrySource;
  readonly env: MutationEnv;
  readonly bus: TableChangeBus;
  readonly clientId: string;
};
