import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type {
  MutateResult,
  Mutation,
} from '@platform/sync-engine-shared/mutations-types';
import type { DatabaseTabs } from './database-tabs';
import type { HarnessHttpClient } from './http-bridge';
import type { LocalStorageTamper, StorageChange } from './storage-faults';

export type HarnessClientLifecycle = ReturnType<
  typeof createControllableLifecycle
>;

export type HarnessClientDbBundle = {
  readonly raw: SqlClient;
  readonly serial: SqlClient;
  readonly tabs: DatabaseTabs;
  readonly tamperTargets?: (
    domain?: StorageChange
  ) => readonly LocalStorageTamper[];
};

export type HarnessSubscription = Disposable & {
  readonly ready: Promise<void>;
};

type HarnessRejection = {
  readonly id: string;
  readonly mutationId: string;
  readonly code: string;
  readonly message: string;
  readonly meta: string | null;
};

export type HarnessClient = {
  readonly id: string;
  readonly actorId: string;
  readonly deviceId: string;
  readonly db: SqlClient;
  readonly dbBundle: HarnessClientDbBundle;
  readonly engine: SyncEngine;
  readonly lifecycle: HarnessClientLifecycle;
  readonly getSyncEngine: () => SyncEngine;
  readonly mutate: <A>(m: Mutation<A>, args: A) => Promise<MutateResult>;
  readonly mutationClient: MutationClient;
  readonly http: HarnessHttpClient;
  readonly pubsubRemakeCount: () => number;
  readonly subscribedTopics: () => readonly string[];
  readonly dispose: (opts?: { readonly keepDb?: boolean }) => Promise<void>;

  readonly online: (value: boolean) => void;
  readonly foreground: (value: boolean) => void;
  readonly connect: () => Promise<void>;
  readonly disconnect: () => Promise<void>;
  readonly clearLocalData: (reason: string) => Promise<void>;
  readonly subscribe: (
    name: string,
    params: Readonly<Record<string, unknown>>
  ) => HarnessSubscription;
  readonly outcome: (mutationId: string) => Promise<'confirmed' | 'rejected'>;
  readonly rejections: () => Promise<readonly HarnessRejection[]>;
  readonly connection: () => string;
  readonly lastError: () => string | null;
  readonly hasSynced: () => boolean;
  readonly nudge: () => Promise<void>;
  readonly postMutations: (
    rows: Parameters<HarnessHttpClient['postMutations']>[0]
  ) => Promise<Awaited<ReturnType<HarnessHttpClient['postMutations']>>>;
};
