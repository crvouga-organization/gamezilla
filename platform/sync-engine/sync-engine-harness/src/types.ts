import type { Timers } from '@platform/clock-shared/types';
import type { Scheduler as VirtualScheduler } from '@platform/test-runtime-shared/scheduler';
import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import type { HarnessClient, HarnessClientDbBundle } from './client';
import type { HarnessAuthStatus } from './client-factory-parts';
import type { ClockSkewTable } from './clock-skew';
import type { EdgeFaultController } from './edge-faults';
import type { HarnessFaultOptions } from './faults';
import type { HarnessDomainPack } from './harness-domain-pack';
import type { SyncNetwork } from './network';
import type { HarnessPubSubBroker } from './pubsub-bridge';
import type { HarnessServer } from './server';
import type { HarnessServerNode } from './server-cluster';

export type ClientMeta = {
  readonly id: string;
  readonly actorId: string;
  readonly deviceId: string;
  lastDbBundle?: HarnessClientDbBundle;
  lastLocalSchema?: LocalDomainSchema;
  lastMutationRegistry?: MutationRegistry;
  lastQueryRegistry?: QueryRegistry;
  lastSessionQuery?: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  };
  lastSchemaEpoch?: number;
};

export type HarnessClientOpts = {
  readonly faults?: HarnessFaultOptions;
  readonly sampleFaults?: boolean;
  readonly dstFaults?: boolean;
  readonly rowImageFanout?: boolean;
  readonly liveResendOnReconnect?: boolean;
  readonly bufferOutboundLive?: boolean;
  readonly atAppPace?: boolean;
  readonly domain: HarnessDomainPack;
  readonly localSchema?: LocalDomainSchema;
  readonly mutationRegistry?: MutationRegistry;
  readonly queryRegistry?: QueryRegistry;
  readonly sessionQuery?: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  };
};

export type AddClientArgs = {
  readonly id: string;
  readonly actorId?: string;
  readonly sessionQuery?: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  };
  readonly localSchema?: LocalDomainSchema;
  readonly mutationRegistry?: MutationRegistry;
  readonly queryRegistry?: QueryRegistry;
  readonly schemaEpoch?: number;
  readonly existingDb?: HarnessClientDbBundle;
};

type HarnessClock = VirtualScheduler['clock'];

export type BootedHarnessKernel = {
  readonly rng: SeededRng;
  readonly clock: HarnessClock;
  readonly clockSkew: ClockSkewTable;
  readonly scheduler: VirtualScheduler;
  readonly timers: Timers;
  readonly network: SyncNetwork;
  server: HarnessServer;
  serverNodes: readonly HarnessServerNode[];
  broker: HarnessPubSubBroker;
  readonly clients: Map<string, HarnessClient>;
  readonly metas: Map<string, ClientMeta>;
  readonly authByDevice: Map<string, ClientMeta>;
  readonly authStatusByDevice: Map<string, HarnessAuthStatus>;
  readonly outdatedTabs: Set<string>;
  readonly storagePressure: import('./storage-pressure').StoragePressureController;
  readonly durableCrashPoints: import('./durable-crash-points').DurableCrashPointController<HarnessClientDbBundle>;
  readonly frozenClients: Set<string>;
  readonly failNextOpenClients: Set<string>;
  readonly nextId: () => string;
  readonly clientOpts: HarnessClientOpts;
  readonly domain: HarnessDomainPack;
  readonly nowFor: (nodeId: string) => number;
  readonly faults: EdgeFaultController;
  unbindHttp: () => void;
  readonly serverPub: ReturnType<HarnessPubSubBroker['createPubSub']>;
};
