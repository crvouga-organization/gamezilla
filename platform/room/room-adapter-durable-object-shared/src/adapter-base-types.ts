import type { Clock, Timers } from '@platform/clock-shared/types';
import type { RoomEffectHandler } from '@platform/room-shared/handler';
import type { RoomServerConfig } from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomModuleName,
  RoomState,
} from '@platform/room-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type {
  DurableObjectInstanceState,
  DurableObjectTelemetry,
  RoomUsageSink,
} from './types';
import type { EntryHolders } from './unsaved-tail';

export type RoomServiceReadyContext = {
  readonly moduleName: RoomModuleName;
  readonly operation: string;
  readonly commandType?: string;
};

export type ResolvedAdapterConfig<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
  Env,
> = {
  modulesByName: ReadonlyMap<RoomModuleName, RoomModule<S, C, E, Identity>>;
  identityHeader: string;
  clientIdHeader: string;
  grantsHeader: string;
  parseIdentity: (raw: string) => Identity | null;
  createStorage: (
    state: DurableObjectInstanceState,
    env: Env,
    moduleName: RoomModuleName,
    holders: EntryHolders
  ) => RoomStorage;
  clock: Clock;
  timers: Timers | undefined;
  createId: CreateId;
  authorize: RoomServerConfig<S, C, E, Identity>['authorize'];
  effectHandlers: readonly RoomEffectHandler[];
  telemetry: (env: Env) => DurableObjectTelemetry;
  serviceIdentity: Identity | null;
  readRoom: ((env: Env, topic: string) => Promise<RoomState>) | undefined;
  ready: () => Promise<void>;
  readyForService: (context: RoomServiceReadyContext) => boolean;
  onAuthorityChange:
    | ((env: Env, topic: string, online: boolean) => Promise<void>)
    | undefined;
  onUsageSummary: RoomUsageSink | undefined;
};
