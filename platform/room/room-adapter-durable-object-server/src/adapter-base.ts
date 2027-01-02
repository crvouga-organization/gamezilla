import { Assert } from '@platform/assert-shared/assert';
import { present } from '@platform/assert-shared/present';
import { ATTR } from '@platform/observability-shared/attributes';
import { bindIdentity } from '@platform/observability-shared/identity-scope';
import { withSpan } from '@platform/observability-shared/span';
import type { ResolvedAdapterConfig } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import {
  DoAlarmHub,
  type DoModuleSchedule,
  openDoModuleSchedule,
} from '@platform/room-adapter-durable-object-shared/do-schedule';
import type {
  DurableObjectInstance,
  DurableObjectInstanceState,
} from '@platform/room-adapter-durable-object-shared/types';
import { decodeRoomGrants } from '@platform/room-server/grants-header';
import { RoomServer } from '@platform/room-server/room-server';
import { emitTamperRefusal } from '@platform/room-shared/room-server-types';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModuleName,
  RoomState,
} from '@platform/room-shared/types';
import { createAuthorityTracker } from './authority-tracker';
import { entryHolders, noteThatItKeepsEntries } from './entry-holders';
import type { WsMeta } from './hibernation-restore';
import {
  acceptRoomUpgrade,
  closeSupersededSockets,
  hasActiveSessionGrant,
  restoreHibernatedSockets,
  validateUpgradeMeta,
  WS_CLOSE_SESSION_LOST,
} from './hibernation-restore';
import {
  observeRoomError,
  observeRoomLiveError,
  observeRoomUpgrade,
  recordSocketFailure,
} from './observability';
import { installPingAutoResponse } from './ping-auto-response';
import { RoomUsageTracker } from './room-usage';
import {
  pruneOrphanedSavedTopics,
  startSavedRoomModules,
} from './saved-topics';
import { handleDoRoomServiceFetch } from './service-fetch';
import {
  dispatchIncomingMessage,
  errorResponse,
  parseModuleQuery,
  parseUpgradeIdentity,
  sendJson,
} from './socket-helpers';
import { StorageFlushTracker } from './storage-coalesce';

const crash: Assert = Assert.crash();

const WS_CLOSE = {
  invalidFrame: 1003,
  frameTooLarge: 1009,
  sessionLost: WS_CLOSE_SESSION_LOST,
} as const;

type AdapterConfig<S extends RoomState, Env> = ResolvedAdapterConfig<
  S,
  RoomCommandPayload,
  RoomEvent,
  string,
  Env
>;

type AdapterServer<S extends RoomState> = RoomServer<
  S,
  RoomCommandPayload,
  RoomEvent,
  string
>;

type AcceptUpgradeArgs<S extends RoomState> = {
  server: AdapterServer<S>;
  identity: string;
  identityRaw: string;
  clientId: string;
  grants: readonly string[];
  moduleName: RoomModuleName;
  schemaVersion: string | undefined;
  topic: string;
  connectedAt: number;
};

export class RoomDurableObjectAdapterBase<S extends RoomState, Env>
  implements DurableObjectInstance
{
  protected readonly ctx: DurableObjectInstanceState;
  readonly _env: Env;
  private readonly config: AdapterConfig<S, Env>;
  private readonly servers = new Map<RoomModuleName, AdapterServer<S>>();
  private readonly storageFlushes: StorageFlushTracker;
  private readonly scheduleFire = new Map<
    RoomModuleName,
    () => Promise<void>
  >();
  private readonly alarmHub: DoAlarmHub;
  private readonly wsMeta = new WeakMap<WebSocket, WsMeta<string>>();
  private restored = false;
  private leaving: WebSocket | undefined;
  private readyPromise: Promise<void> | undefined;
  private readonly telemetry;
  private readonly authority;
  private readonly usage: RoomUsageTracker;

  constructor(
    ctx: DurableObjectInstanceState,
    env: Env,
    config: AdapterConfig<S, Env>
  ) {
    crash.defined(ctx, 'durable object adapter requires instance state');
    crash.defined(config, 'durable object adapter requires config');
    this.ctx = ctx;
    this._env = env;
    this.config = config;
    this.alarmHub = new DoAlarmHub(ctx.storage, config.clock);
    this.telemetry = config.telemetry(env);
    this.authority = createAuthorityTracker(ctx, config, env);
    this.storageFlushes = new StorageFlushTracker(ctx);
    this.usage = new RoomUsageTracker(config.clock, config.onUsageSummary);
    installPingAutoResponse(ctx);
  }

  async alarm(): Promise<void> {
    try {
      await this.alarmHub.ring(() =>
        withSpan('room.alarm', () => this.fireDueTimers(), {
          [ATTR.CODE_FUNCTION_NAME]: 'alarm',
        })
      );
    } finally {
      this.flushTelemetry();
    }
  }

  private async fireDueTimers(): Promise<void> {
    await this.ensureReady();
    await this.ensureRestored();
    const savedModules = await startSavedRoomModules({
      ctx: this.ctx,
      moduleNames: this.config.modulesByName.keys(),
      hasServer: (name) => this.servers.has(name),
      recordRead: (name) => this.usage.recordStorageRead(name),
      open: (name, topic) =>
        this.usage.trackActive(name, () =>
          this.getOrCreateServer(topic, name).then(() => undefined)
        ),
    });
    await this.storageFlushes.flushAll();
    for (const [moduleName, fire] of this.scheduleFire.entries())
      await this.usage.trackActive(moduleName, fire);
    await this.storageFlushes.flushAll();
    await pruneOrphanedSavedTopics({
      ctx: this.ctx,
      savedModules,
      lastSeqOf: (name) => this.servers.get(name)?.lastSeq,
      alarmHub: this.alarmHub,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      const { serviceIdentity } = this.config;
      if (url.pathname === '/room-service' && serviceIdentity !== null) {
        const name = parseModuleQuery(url, this.config.modulesByName);
        if (name instanceof Response) return name;
        const topic = url.searchParams.get('topic') ?? '';
        if (topic.length === 0) return errorResponse(400, 'missing topic');
        return await this.usage.trackActive(name, () =>
          handleDoRoomServiceFetch(request, name, topic, {
            ctx: this.ctx,
            servers: this.servers,
            wsMeta: this.wsMeta,
            serviceIdentity,
            hasAuthorityGrants: (g) => this.authority.hasGrants(name, g),
            onAuthorityLost: (t) => this.authority.lost(t),
            ensureRestored: () => this.ensureRestored(),
            ensureReady: () => this.ensureReady(),
            needsReady: (c) => this.config.readyForService(c),
            getOrCreateServer: (t, m) => this.getOrCreateServer(t, m),
            flushStorage: (m) => this.storageFlushes.flushModule(m),
            onCommandHandled: () => this.usage.recordCommandHandled(name),
            onAfterDisconnect: () =>
              this.usage.emitIfLastDetached(this.ctx, this.wsMeta, name),
          })
        );
      }
      return await observeRoomUpgrade(
        request,
        {
          moduleName: url.searchParams.get('module')?.trim() ?? '',
          topic: url.searchParams.get('topic')?.trim() ?? '',
        },
        () => this.handleUpgrade(request, url)
      );
    } finally {
      this.flushTelemetry();
    }
  }

  private async handleUpgrade(request: Request, url: URL): Promise<Response> {
    await this.ensureRestored();
    const checked = validateUpgradeMeta({
      request,
      url,
      config: this.config,
      errorResponse,
      parseModuleQuery,
    });
    if (checked instanceof Response) return checked;
    const { topic, moduleName, schemaVersion } = checked;
    return this.usage.trackActive(moduleName, async () => {
      const auth = parseUpgradeIdentity(
        request,
        this.config.identityHeader,
        this.config.parseIdentity
      );
      if (auth instanceof Response) return auth;
      bindIdentity({ userId: auth.identityRaw });
      const grants = decodeRoomGrants(
        request.headers.get(this.config.grantsHeader)
      );
      if (!hasActiveSessionGrant(grants, this.config.clock.now()))
        return errorResponse(401, 'session expired');
      const server = await this.getOrCreateServer(topic, moduleName);
      const { identity, identityRaw } = auth;
      const clientId = this.resolveClientId(request);
      const nowMs = this.config.clock.now();
      const base = {
        server,
        identity,
        identityRaw,
        clientId,
        grants,
        moduleName,
        topic,
      };
      const refusal = await this.config.onBeforeUpgrade?.({
        ...base,
        env: this._env,
        request,
        url,
        nowMs,
      });
      if (refusal !== undefined && refusal !== null) return refusal;
      const response = this.acceptUpgrade({
        ...base,
        schemaVersion,
        connectedAt: nowMs,
      });
      await this.authority.upgraded(moduleName, topic, grants);
      this.ctx.waitUntil(this.ensureReady().catch(() => undefined));
      return response;
    });
  }

  private resolveClientId(request: Request): string {
    const header = request.headers.get(this.config.clientIdHeader)?.trim();
    return header ? header : this.config.createId();
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    let observed = true;
    let activeModule = this.wsMeta.get(ws)?.moduleName;
    if (activeModule !== undefined) this.usage.beginActive(activeModule);
    try {
      await this.ensureReady();
      await this.ensureRestored();
      const routed = this.routeSocket(ws);
      if (routed === null) return;
      const { server, meta } = routed;
      if (activeModule === undefined) {
        activeModule = meta.moduleName;
        this.usage.beginActive(activeModule);
      }
      observed = await dispatchIncomingMessage({
        meta,
        message,
        ws,
        frameTooLargeCode: WS_CLOSE.frameTooLarge,
        invalidFrameCode: WS_CLOSE.invalidFrame,
        onCommands: (n) => this.usage.recordCommandHandled(meta.moduleName, n),
        receive: (parsed) =>
          server.peer(meta.id, meta.identity).receive(parsed),
      });
    } finally {
      if (activeModule !== undefined) this.usage.endActive(activeModule);
      if (observed) this.flushTelemetry();
    }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    try {
      await this.ensureRestored();
      const meta = this.wsMeta.get(ws);
      if (meta === undefined)
        this.ctx.waitUntil(this.storageFlushes.flushAll());
      else
        await this.usage.trackActive(meta.moduleName, () =>
          observeRoomError(meta, error, () => this.leave(ws))
        );
    } finally {
      this.flushTelemetry();
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    let activeModule: RoomModuleName | undefined;
    try {
      await this.ensureRestored(ws);
      activeModule = this.wsMeta.get(ws)?.moduleName;
      if (activeModule !== undefined) this.usage.beginActive(activeModule);
      this.leave(ws);
    } finally {
      if (activeModule !== undefined) this.usage.endActive(activeModule);
      this.flushTelemetry();
    }
  }

  private leave(ws: WebSocket): void {
    const meta = this.wsMeta.get(ws);
    if (meta === undefined) return;
    this.wsMeta.delete(ws);
    this.authority.detach(
      this.servers.get(meta.moduleName),
      meta.id,
      meta.topic
    );
    this.storageFlushes.scheduleModuleFlush(meta.moduleName);
    this.usage.emitIfLastDetached(this.ctx, this.wsMeta, meta.moduleName);
  }

  private ensureReady(): Promise<void> {
    crash.defined(this.config.ready, 'DO ready hook required');
    this.readyPromise ??= this.config.ready().catch((error: unknown) => {
      this.readyPromise = undefined;
      throw error;
    });
    return this.readyPromise;
  }

  private async ensureRestored(leaving?: WebSocket): Promise<void> {
    crash.defined(this.ctx.storage, 'DO storage required');
    if (this.restored) return;
    await this.ctx.blockConcurrencyWhile(async () => {
      if (this.restored) return;
      this.leaving = leaving;
      const restoreStartedAt = this.config.clock.now();
      try {
        await restoreHibernatedSockets({
          ctx: this.ctx,
          config: this.config,
          servers: this.servers,
          wsMeta: this.wsMeta,
          createServerLocked: (t, m) => this.createServerLocked(t, m),
          flushStorage: (m) => this.storageFlushes.flushModule(m),
          sendJson,
          leaving,
          leave: (ws) => this.leave(ws),
          onModuleRestored: (m) =>
            this.usage.recordHibernationRestore(
              m,
              this.config.clock.now() - restoreStartedAt
            ),
        });
      } finally {
        this.leaving = undefined;
      }
      this.authority.restored(this.servers.values());
      this.restored = true;
    });
  }

  private routeSocket(
    ws: WebSocket
  ): { server: AdapterServer<S>; meta: WsMeta<string> } | null {
    const meta = this.wsMeta.get(ws);
    if (meta === undefined) {
      ws.close(WS_CLOSE.sessionLost, 'socket lost adapter routing state');
      return null;
    }
    const server = this.servers.get(meta.moduleName);
    crash.ok(
      server !== undefined,
      'RoomServer missing for routed socket — module was deregistered after upgrade',
      { moduleName: meta.moduleName }
    );
    return { server, meta };
  }

  private async createServerLocked(
    topic: string,
    moduleName: RoomModuleName
  ): Promise<AdapterServer<S>> {
    const existing = this.servers.get(moduleName);
    if (existing !== undefined) {
      crash.ok(
        existing.topic === topic,
        'RoomServer topic drifted within a DO instance — gateway must key DO id by topic',
        { existing: existing.topic, requested: topic, moduleName }
      );
      return existing;
    }
    const moduleImpl = this.config.modulesByName.get(moduleName);
    crash.ok(moduleImpl !== undefined, 'module disappeared', { moduleName });
    let server: AdapterServer<S> | undefined;
    const schedule = openDoModuleSchedule({
      moduleName,
      clock: this.config.clock,
      createId: this.config.createId,
      hub: this.alarmHub,
      storage: this.usage.wrapStorage(this.ctx.storage, moduleName),
      topic,
      injectCommand: (cmd) =>
        present(server, 'room server').injectCommand({
          id: cmd.id,
          payload: cmd.payload,
          identity: cmd.identity,
        }),
    });
    server = this.buildRoomServer(topic, moduleName, moduleImpl, schedule);
    await server.ready;
    this.servers.set(moduleName, server);
    this.scheduleFire.set(moduleName, schedule.fireDue);
    crash.equals(server.topic, topic, 'RoomServer topic mismatch');
    return server;
  }

  private buildRoomServer(
    topic: string,
    moduleName: RoomModuleName,
    moduleImpl: NonNullable<
      ReturnType<AdapterConfig<S, Env>['modulesByName']['get']>
    >,
    schedule: DoModuleSchedule
  ): AdapterServer<S> {
    const storage = this.config.createStorage(
      this.usage.wrapContext(this.ctx, moduleName),
      this._env,
      moduleName,
      entryHolders(() => this.socketsOf(moduleName))
    );
    this.storageFlushes.track(moduleName, storage);
    const { timers, authorize, clock, effectHandlers } = this.config;
    return new RoomServer({
      topic,
      module: moduleImpl,
      readRoom: this.config.readRoom?.bind(null, this._env),
      storage,
      clock,
      ...(timers === undefined ? {} : { timers }),
      onError: (error) => this.reportLiveError(error, moduleName),
      ...(authorize === undefined ? {} : { authorize }),
      effectHandlers: [schedule.handler, ...effectHandlers],
      onKeepsEntries: (id, entryLimit) =>
        noteThatItKeepsEntries(this.ctx, id, entryLimit),
      onForgotten: async () => {
        await schedule.forget();
        if (moduleImpl.connections.view !== undefined) {
          this.authority.lost(topic);
        }
        this.usage.emit(moduleName, 'forgotten');
      },
      onTamper: (event) => emitTamperRefusal(event),
    });
  }

  private socketsOf(moduleName: RoomModuleName): readonly WebSocket[] {
    const sockets = this.ctx.getWebSockets(moduleName);
    return this.leaving === undefined ? sockets : [...sockets, this.leaving];
  }

  private reportLiveError(error: unknown, moduleName: RoomModuleName): void {
    const flush = this.flushTelemetry.bind(this);
    this.ctx.waitUntil(observeRoomLiveError(error, moduleName).finally(flush));
  }

  private getOrCreateServer(
    topic: string,
    moduleName: RoomModuleName
  ): Promise<AdapterServer<S>> {
    return this.ctx.blockConcurrencyWhile(() =>
      this.createServerLocked(topic, moduleName)
    );
  }

  private acceptUpgrade(args: AcceptUpgradeArgs<S>): Response {
    const { server, identityRaw, clientId, moduleName } = args;
    this.supersedeActorSession(server, identityRaw, clientId);
    const response = acceptRoomUpgrade({
      ctx: this.ctx,
      wsMeta: this.wsMeta,
      id: this.config.createId(),
      sendJson,
      ...args,
    });
    this.storageFlushes.pinOpening(moduleName);
    this.usage.recordConnectionOpened(moduleName);
    return response;
  }

  private flushTelemetry(): void {
    this.telemetry.flushWith(this.ctx.waitUntil.bind(this.ctx));
  }

  private supersedeActorSession(
    server: AdapterServer<S>,
    identityRaw: string,
    clientId: string
  ): void {
    const { ctx, wsMeta } = this;
    closeSupersededSockets({
      ctx,
      wsMeta,
      server,
      identityRaw,
      clientId,
      onFailure: recordSocketFailure,
    });
  }
}
