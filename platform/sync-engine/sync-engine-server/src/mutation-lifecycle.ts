import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { ReplayAuth } from './replay-mutation';

export type MutationTxWrapper = (args: {
  readonly tx: MutationDb;
  readonly auth: ReplayAuth;
  readonly mutationId: string;
}) => MutationDb;

export type CommittedMutations = {
  readonly db: SqlClient;
  readonly auth: ReplayAuth;
  readonly mutationIds: readonly string[];
  readonly captures?: readonly WriteCaptureSnapshot[];
};

type CommittedMutationListener = (batch: CommittedMutations) => Promise<void>;

type SettleCommitted = (followOn: () => Promise<void>) => Promise<void>;

export type MutationLifecycle = {
  readonly settleCommitted?: SettleCommitted;
  readonly wrapMutationTx?: MutationTxWrapper;
  readonly onCommittedMutations?: CommittedMutationListener;
};
