import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type {
  ResolvedAdapterConfig,
  RoomServiceReadyContext,
  RoomUpgradeContext,
} from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import type {
  DurableObjectClass,
  DurableObjectInstanceState,
  DurableObjectTelemetry,
  RoomUsageSink,
  RoomUsageSummary,
  RoomUsageTrigger,
} from '@platform/room-adapter-durable-object-shared/types';
import type { EntryHolders } from '@platform/room-adapter-durable-object-shared/unsaved-tail';
import { ROOM_GRANTS_HEADER } from '@platform/room-server/grants-header';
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
import { assertRoomModuleName } from '@platform/room-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { RoomDurableObjectAdapterBase } from './adapter-base';

export type { RoomUsageSink, RoomUsageSummary, RoomUsageTrigger };

const DEFAULT_IDENTITY_HEADER = 'x-actor-id' as const;
const DEFAULT_CLIENT_ID_HEADER = 'x-actor-client-id' as const;

type AdapterModule<S extends RoomState> = RoomModule<
  S,
  RoomCommandPayload,
  RoomEvent,
  string
>;

export type CreateDurableObjectAdapterOptions<
  S extends RoomState,
  Env = unknown,
> = {
  modules: readonly AdapterModule<S>[];
  identityHeader?: string;
  clientIdHeader?: string;
  parseIdentity?: (raw: string) => string | null;
  grantsHeader?: string;
  authorize?: RoomServerConfig<
    S,
    RoomCommandPayload,
    RoomEvent,
    string
  >['authorize'];
  readRoom?: (env: Env, topic: string) => Promise<RoomState>;
  ready?: () => Promise<void>;
  readyForService?: (context: RoomServiceReadyContext) => boolean;
  onBeforeUpgrade?: (
    context: RoomUpgradeContext<Env>
  ) => Promise<Response | null>;
  createStorage?: (
    state: DurableObjectInstanceState,
    env: Env,
    moduleName: RoomModuleName,
    holders: EntryHolders
  ) => RoomStorage;
  clock: Clock;
  timers?: Timers;
  createId: CreateId;
  effectHandlers?: readonly RoomEffectHandler[];
  telemetry: (env: Env) => DurableObjectTelemetry;
  serviceIdentity?: string;
  onAuthorityChange?: (
    env: Env,
    topic: string,
    online: boolean
  ) => Promise<void>;
  onUsageSummary?: RoomUsageSink | undefined;
};

function defaultParseIdentity(raw: string): string | null {
  return raw.length === 0 ? null : raw;
}

function indexModulesByName<S extends RoomState>(
  modules: readonly AdapterModule<S>[]
): Map<RoomModuleName, AdapterModule<S>> {
  const modulesByName = new Map<RoomModuleName, AdapterModule<S>>();
  for (const mod of modules) {
    const name = assertRoomModuleName(String(mod.name));
    if (modulesByName.has(name)) {
      assert.fail(
        `createDurableObjectAdapter: duplicate module name ${JSON.stringify(name)}`
      );
    }
    modulesByName.set(name, mod);
  }
  return modulesByName;
}

function resolveOptions<S extends RoomState, Env>(
  options: CreateDurableObjectAdapterOptions<S, Env>
): ResolvedAdapterConfig<S, RoomCommandPayload, RoomEvent, string, Env> {
  const { modules } = options;
  assert.nonEmptyArray(
    modules,
    'createDurableObjectAdapter: `modules` must be a non-empty array of RoomModule values'
  );
  return {
    modulesByName: indexModulesByName(modules),
    identityHeader: options.identityHeader ?? DEFAULT_IDENTITY_HEADER,
    clientIdHeader: options.clientIdHeader ?? DEFAULT_CLIENT_ID_HEADER,
    grantsHeader: options.grantsHeader ?? ROOM_GRANTS_HEADER,
    parseIdentity: options.parseIdentity ?? defaultParseIdentity,
    createStorage:
      options.createStorage ??
      ((state, _env, moduleName, holders) =>
        new DurableObjectRoomStorage(state.storage, moduleName, {
          holders,
          createKey: options.createId,
        })),
    clock: options.clock,
    timers: options.timers,
    createId: options.createId,
    authorize: options.authorize,
    readRoom: options.readRoom,
    ready: options.ready ?? (() => Promise.resolve()),
    readyForService: options.readyForService ?? (() => true),
    onBeforeUpgrade: options.onBeforeUpgrade,
    effectHandlers: options.effectHandlers ?? [],
    telemetry: options.telemetry,
    serviceIdentity: options.serviceIdentity ?? null,
    onAuthorityChange: options.onAuthorityChange,
    onUsageSummary: options.onUsageSummary,
  };
}

export function createDurableObjectAdapter<S extends RoomState, Env = unknown>(
  options: CreateDurableObjectAdapterOptions<S, Env>
): DurableObjectClass<Env> {
  const config = resolveOptions(options);
  return class RoomDurableObjectAdapter extends RoomDurableObjectAdapterBase<
    S,
    Env
  > {
    constructor(ctx: DurableObjectInstanceState, env: Env) {
      super(ctx, env, config);
    }
  };
}
