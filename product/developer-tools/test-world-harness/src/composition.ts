import type { PushPort } from '@platform/device-shared/push';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  RoomStorageTopicReplace,
  RoomStorageTopicSnapshot,
} from '@platform/room-adapter-memory-shared/room-storage';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomActor, RoomState } from '@platform/room-shared/types';
import type { InhouseAuthProviderOptions } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ExternalReads } from '@platform/sync-engine-server/external-reads';
import type {
  CatalogAction,
  CatalogProperty,
} from '@platform/test-runtime-shared/effect';
import type { Random } from '@platform/uuid-shared/create-id';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { SubClient } from '@product/app-module-client/client';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import type {
  RoomGrantsCtx,
  RoomSeedTarget,
  SubServer,
} from '@product/app-module-shared/server';
import type { EnvTime } from '@product/app-module-shared/sync';
import type { AppHostCapabilities } from '@product/app-root-client/embedded-app-context';

import type { ProductHarness } from './harness';
import type { HarnessRelease } from './release';

export type MigrateHarnessPostgres = (args: {
  readonly sqlClient: SqlClient;
  readonly pool: Pool;
  readonly now: () => number;
}) => Promise<void>;

type HarnessRoomInspect = {
  readonly topic: string;
  readonly committedState: RoomState;
  readonly roster: readonly RoomActor[];
  readonly storage: RoomStorageTopicSnapshot | null;
};

export type ResolvedHarnessRoomActor = RoomGrantsCtx['actor'] & {
  readonly sessionUnrecognised: boolean;
};

export type HarnessRoomGateway = {
  readonly roomGrants: (args: {
    readonly topic: string;
    readonly actor: RoomGrantsCtx['actor'];
  }) => Promise<readonly string[]>;
  readonly resolveActor?: (args: {
    readonly token: string | null;
    readonly deviceId: string;
  }) => Promise<ResolvedHarnessRoomActor>;
  readonly roomAdmitted?: (args: {
    readonly topic: string;
    readonly actor: RoomGrantsCtx['actor'];
    readonly grants: readonly string[];
  }) => Promise<void>;
  readonly roomSeedGrant?: (args: {
    readonly topic: string;
    readonly actor: RoomGrantsCtx['actor'];
  }) => Promise<string | null>;
  readonly applyRoomSeedGrant?: (args: {
    readonly topic: string;
    readonly actor: RoomGrantsCtx['actor'];
    readonly grant: string;
    readonly server: RoomSeedTarget;
  }) => Promise<boolean>;
};

export type HarnessRoomNode = {
  readonly clientRandom?: Random;
  readonly services: RoomServicePort;
  readonly createTransport: NonNullable<ClientEnv['room']>;
  readonly createAdmittedTransport: (args: {
    readonly topic: string;
    readonly identity: string;
    readonly clientId: string;
    readonly grants: readonly string[];
  }) => ReturnType<ClientEnv['room']>;
  listTopics(): readonly string[];
  inspect(topic: string): HarnessRoomInspect | null;
  subscribe(listener: () => void): () => void;
  exportTopic(topic: string): RoomStorageTopicSnapshot | null;
  replaceTopic(topic: string, next: RoomStorageTopicReplace): Promise<void>;
  dropTopic(topic: string): void;
  dispose(): void;
};

export type HarnessEmailLinks = NonNullable<
  InhouseAuthProviderOptions['emailLinks']
>;

export type HarnessComposition = {
  readonly host?: Partial<AppHostCapabilities>;
  readonly authProvider?: AuthProviderModule;
  readonly emailLinks?: HarnessEmailLinks;
  readonly name: string;
  readonly app: ComposedSubs;
  readonly clients: readonly SubClient[];
  readonly servers: (deps: {
    readonly billing: SubscriptionProviders | null;
    readonly rooms: RoomServicePort;
    readonly externalReads?: () => ExternalReads | null;
  }) => readonly SubServer[];
  readonly migratePostgres?: MigrateHarnessPostgres;
  readonly migrateFingerprint?: string;
  readonly roomNode?: (
    env: EnvTime,
    gateway: HarnessRoomGateway
  ) => HarnessRoomNode;
  readonly pushOn?: (clientId: string) => PushPort;
  readonly seedServer?: (sqlClient: SqlClient) => Promise<void>;
  readonly release?: HarnessRelease;
  readonly beforeScenario?: (s: ProductHarness) => Promise<void>;
  readonly billingOffer?: SubscriptionOffer;
  readonly properties?: readonly CatalogProperty<ProductHarness>[];
  readonly actions?: readonly CatalogAction<ProductHarness>[];
};

export function noRoomNode(compositionName: string): HarnessRoomNode {
  const absent = (): never => {
    throw new Error(`harness '${compositionName}' composes no room host`);
  };
  return {
    services: {
      setAvailability: absent,
      read: absent,
      hasAuthority: absent,
      send: absent,
      eraseIdentity: absent,
      disconnect: absent,
      sendAndDisconnect: absent,
    },
    createTransport: () => {
      throw new Error(
        `harness '${compositionName}' composes no room host; add one to its composition`
      );
    },
    createAdmittedTransport: absent,
    listTopics: () => [],
    inspect: () => null,
    subscribe: () => () => undefined,
    exportTopic: () => null,
    replaceTopic: () => Promise.resolve(),
    dropTopic: () => undefined,
    dispose: () => undefined,
  };
}
