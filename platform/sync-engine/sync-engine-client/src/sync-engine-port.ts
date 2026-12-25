import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { QueryRetryNotice } from '@platform/sync-engine-shared/define-query';
import type {
  AnyServerMutation,
  Mutation,
  MutationEnv,
  MutationRegistry,
  MutationResult,
} from '@platform/sync-engine-shared/mutations-types';
import type {
  ObservableQuery,
  QueryParams,
  QueryRegistry,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import type { EngineBlobs } from '@platform/sync-engine-snapshots-client/engine-blobs';
import type {
  OperationSelection,
  OperationWatch,
} from '@platform/sync-engine-snapshots-client/operation-observer';
import type { QueryWatch } from '@platform/sync-engine-snapshots-client/query-state';
import type { RetentionLimits } from '@platform/sync-engine-snapshots-client/result-retention';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { SyncEnginePushOptions } from './attach-configured-push';
import type { MutationCancellation } from './cancel-unaccepted-mutation';
import type {
  LocalDomainSchema,
  LocalMigratePhase,
} from './local-schema-migrate';
import type {
  MutationFeedback,
  MutationFeedbackScope,
  MutationStatus,
  UnackedWriteRejection,
} from './mutation-status';
import type { MutationUploadRow } from './mutation-upload-queue';
import type { ScheduleNotify } from './sql-watch';
import type {
  QueryRequest,
  QuerySubscription,
  QuerySubscriptionSpec,
} from './subscription-runtime';
import type { SyncStatusSubscription } from './sync-status';
import type { WriteRefusal } from './write-outcome-reads';

export type SyncEngineQuerySubscriptionSpec = {
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
};

export type SubscribeQueriesHandle = {
  readonly ready: Promise<boolean>;
  readonly unsubscribe: () => void;
};

export type WatchSubscription<T> = {
  readonly getSnapshot: () => T;
  readonly getHydrated: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
};

export type SqlWatchSubscription<T> = WatchSubscription<readonly T[]> & {
  readonly getRowPages?: () => readonly (readonly T[])[];
};

export type ClearLocalDataReason =
  | 'cache'
  | 'signed-out'
  | 'revoked'
  | 'replaced';

export type SyncEngine = {
  readonly db: SqlClient;
  watch<T extends Record<string, unknown>>(
    query: Sql<T>
  ): SqlWatchSubscription<T>;
  openQuery<D extends ObservableQuery>(
    def: D,
    params: QueryParams<D>
  ): QueryWatch<QueryValue<D>>;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  clearLocalData(options?: {
    readonly reason?: ClearLocalDataReason;
  }): Promise<void>;
  waitForFirstSync(): Promise<void>;
  refreshQueries(): Promise<void>;
  readonly subscribeQuery: (
    queryName: string,
    parameters: Readonly<Record<string, unknown>>,
    options?: {
      readonly onQueryNotice?: (notice: QueryRetryNotice | null) => void;
    }
  ) => QuerySubscription;
  readonly subscribeQueries: (
    specs: readonly SyncEngineQuerySubscriptionSpec[]
  ) => SubscribeQueriesHandle;
  readonly status: SyncStatusSubscription;
  readonly mutationOutcome: (mutationId: string) => Promise<MutationStatus>;
  readonly mutationFeedback: (
    mutationName: string,
    scope?: MutationFeedbackScope
  ) => WatchSubscription<readonly MutationFeedback[]>;
  openOperation<D extends AnyServerMutation>(
    def: D,
    selection?: OperationSelection
  ): OperationWatch<MutationResult<D>>;
  readonly listRejections: () => Promise<readonly UnackedWriteRejection[]>;
  readonly unheardRefusals: () => WatchSubscription<readonly WriteRefusal[]>;
  readonly pendingMutationCount: () => Promise<number>;
  readonly blobs: EngineBlobs;
  readonly cancelUnacceptedMutation: (
    mutationId: string
  ) => Promise<MutationCancellation>;
  readonly trackUploadRetry?:
    | ((id: string, signal: AbortSignal) => (() => void) | undefined)
    | undefined;
  readonly wakeUploads: () => void;
  readonly notifyLocalMutation: (
    mutation: Mutation<unknown>,
    args: unknown,
    capture: import('@platform/sync-engine-shared/write-capture').WriteCaptureSnapshot
  ) => void;
  readonly ensurePush: () => void;
  readonly registerMutationDrain: (drain: () => Promise<void>) => () => void;
};

export type CreateLocalSyncEngineOptions = {
  readonly db: SqlClient;
  readonly localSchema: LocalDomainSchema;
  readonly mutationRegistry?: MutationRegistry | undefined;
  readonly loadMutationRegistry?: (() => Promise<MutationRegistry>) | undefined;
  readonly surfacedMutationNames?: readonly string[] | undefined;
  readonly getMutationEnv: () => MutationEnv;
  readonly getClientId: () => string;
  readonly sessionQueries: readonly QuerySubscriptionSpec[];
  readonly postQueries: (
    requests: readonly QueryRequest[]
  ) => Promise<readonly QueryResponse[]>;
  readonly postMutations: (
    mutations: readonly MutationUploadRow[]
  ) => Promise<unknown>;
  readonly isAuthRevoked: (error: unknown) => boolean;
  readonly deleteDatabase: () => Promise<void>;
  readonly blobs?: BlobTransport;
  readonly push?: SyncEnginePushOptions;
  readonly queryRegistry?: QueryRegistry;
  readonly lifecycle?: AppLifecycle;
  readonly now: () => number;
  readonly timers: Timers;
  readonly createId: CreateId;
  readonly random?: () => number;
  readonly reconcileIntervalMs?: number;
  readonly schemaEpoch?: number;
  readonly waitUntilAvailable?: (signal?: AbortSignal | null) => Promise<void>;
  readonly onLocalMigratePhase?: (
    phase: LocalMigratePhase
  ) => void | Promise<void>;
  readonly subscribeExternalDbChanged?: (listener: () => void) => () => void;
  readonly enableMutationUpload?: boolean;
  readonly uploadsHandedOver?: Promise<void>;
  readonly scheduleNotify?: ScheduleNotify;
  readonly retention?: RetentionLimits;
};
