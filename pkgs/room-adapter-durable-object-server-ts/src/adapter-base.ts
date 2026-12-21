import { Assert } from '@pkgs/assert-root-shared-ts/assert';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import { serializeTraceContext } from '@pkgs/observability-root-shared-ts/correlation';
import { bindIdentity } from '@pkgs/observability-root-shared-ts/identity-scope';
import { withSpan } from '@pkgs/observability-root-shared-ts/span';
import type { ResolvedAdapterConfig } from '@pkgs/room-adapter-durable-object-shared-ts/adapter-base-types';
import {
  DoAlarmHub,
  openDoModuleSchedule,
} from '@pkgs/room-adapter-durable-object-shared-ts/do-schedule';
import { writeRoomSocketAttachment } from '@pkgs/room-adapter-durable-object-shared-ts/socket-attachment';
import { roomDoKeyNs } from '@pkgs/room-adapter-durable-object-shared-ts/storage-keys';
import type {
  DurableObjectInstance,
  DurableObjectInstanceState,
  WebSocketUpgradeResponseInit,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';
import { newWebSocketPair } from '@pkgs/room-adapter-durable-object-shared-ts/types';
import { decodeRoomGrants } from '@pkgs/room-root-server-ts/grants-header';
import { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import { exceedsClientFrameLimit } from '@pkgs/room-root-shared-ts/bounds';
import { isReservedRoomIdentity } from '@pkgs/room-root-shared-ts/service-identity';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModuleName,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import { parseRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { isRealtimeClientFrame } from '@pkgs/room-root-shared-ts/wire';
import { createAuthorityTracker } from './authority-tracker';
import type { WsMeta } from './hibernation-restore';
import {
  restoreHibernatedSockets,
  WS_CLOSE_SESSION_LOST,
} from './hibernation-restore';
import {
  observeRoomError,
  observeRoomLiveError,
  observeRoomMessage,
  observeRoomUpgrade,
  recordSocketFailure,
} from './observability';
import { installPingAutoResponse } from './ping-auto-response';
import { handleDoRoomServiceFetch } from './service-fetch';
import {
  errorResponse,
  parseJsonOrNull,
  sendJson,
  utf8Decoder,
  utf8Encoder,
} from './socket-helpers';
import { persistModuleTopic, StorageFlushTracker } from './storage-coalesce';

const crash: Assert = Assert.crash();

const WS_CLOSE = {
  invalidFrame: 1003,
  frameTooLarge: 1009,
  sessionLost: WS_CLOSE_SESSION_LOST,
  sessionTakenOver: 4000,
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
  private readonly telemetry;
  private readonly authority;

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
    this.alarmHub = new DoAlarmHub(ctx.storage, [
      ...config.modulesByName.keys(),
    ]);
    this.telemetry = config.telemetry(env);
    this.authority = createAuthorityTracker(ctx, config, env);
    this.storageFlushes = new StorageFlushTracker(ctx);
    installPingAutoResponse(ctx);
  }

  async alarm(): Promise<void> {
    try {
      await withSpan(
        'room.alarm',
        async () => {
          await this.ensureRestored();
          await this.ensureServersForPendingAlarms();
          await this.storageFlushes.flushAll();
          for (const fire of this.scheduleFire.values()) {
            await fire();
          }
          await this.storageFlushes.flushAll();
        },
        { [ATTR.CODE_FUNCTION_NAME]: 'alarm' }
      );
    } finally {
      this.flushTelemetry();
    }
  }

  private async ensureServersForPendingAlarms(): Promise<void> {
    for (const moduleName of this.config.modulesByName.keys()) {
      if (this.servers.has(moduleName)) continue;
      const ns = roomDoKeyNs(moduleName);
      const topic = await this.ctx.storage.get<string>(ns.topic);
      if (typeof topic !== 'string' || topic.length === 0) continue;
      const pending = await this.ctx.storage.list({
        prefix: ns.schedulePrefix,
        limit: 1,
      });
      if (pending.size === 0) continue;
      await this.getOrCreateServer(topic, moduleName);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (
        url.pathname === '/room-service' &&
        this.config.serviceIdentity !== null
      ) {
        const name = this.parseModuleQuery(url);
        if (name instanceof Response) return name;
        const topic = url.searchParams.get('topic') ?? '';
        if (topic.length === 0) return errorResponse(400, 'missing topic');
        return await handleDoRoomServiceFetch(request, name, topic, {
          ctx: this.ctx,
          servers: this.servers,
          wsMeta: this.wsMeta,
          serviceIdentity: this.config.serviceIdentity,
          hasAuthorityGrants: (grants) =>
            this.authority.hasGrants(name, grants),
          onAuthorityLost: (lostTopic) => this.authority.lost(lostTopic),
          ensureRestored: () => this.ensureRestored(),
          getOrCreateServer: (t, m) => this.getOrCreateServer(t, m),
          flushStorage: (m) => this.storageFlushes.flushModule(m),
        });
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
    const topic = url.searchParams.get('topic')?.trim() ?? '';
    if (topic.length === 0) return errorResponse(400, 'missing topic');
    const moduleName = this.parseModuleQuery(url);
    if (moduleName instanceof Response) return moduleName;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return errorResponse(426, 'expected WebSocket upgrade');
    }
    const auth = this.parseUpgradeIdentity(request);
    if (auth instanceof Response) return auth;
    const schemaVersion =
      this.config.modulesByName.get(moduleName)?.connections.schemaVersion;
    if (
      schemaVersion !== undefined &&
      url.searchParams.get('roomSchema') !== schemaVersion
    )
      return errorResponse(426, 'upgrade_required');
    bindIdentity({ userId: auth.identityRaw });
    const server = await this.getOrCreateServer(topic, moduleName);
    const grants = decodeRoomGrants(
      request.headers.get(this.config.grantsHeader)
    );
    const response = this.acceptUpgrade({
      server,
      identity: auth.identity,
      identityRaw: auth.identityRaw,
      schemaVersion,
      clientId: this.resolveClientId(request),
      grants,
      moduleName,
      topic,
    });
    await this.authority.upgraded(moduleName, topic, grants);
    return response;
  }

  private parseUpgradeIdentity(
    request: Request
  ): { identity: string; identityRaw: string } | Response {
    const identityRaw =
      request.headers.get(this.config.identityHeader)?.trim() ?? '';
    const identity = this.config.parseIdentity(identityRaw);
    if (identity === null) {
      return errorResponse(401, 'missing or invalid identity header');
    }
    if (isReservedRoomIdentity(identityRaw)) {
      return errorResponse(403, 'identity is reserved for the room itself');
    }
    return { identity, identityRaw };
  }

  private resolveClientId(request: Request): string {
    const header =
      request.headers.get(this.config.clientIdHeader)?.trim() ?? '';
    return header.length > 0 ? header : this.config.createId();
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    let observed = true;
    try {
      await this.ensureRestored();
      const routed = this.routeSocket(ws);
      if (routed === null) return;
      const { server, meta } = routed;
      const text =
        typeof message === 'string' ? message : utf8Decoder.decode(message);
      const realtime = exceedsClientFrameLimit(text)
        ? null
        : parseJsonOrNull(text);
      if (isRealtimeClientFrame(realtime)) {
        observed = false;
        try {
          await server.peer(meta.id, meta.identity).receive(realtime);
        } catch (error: unknown) {
          observed = true;
          recordSocketFailure(error, 'message');
          throw error;
        }
        return;
      }
      await observeRoomMessage(
        meta,
        utf8Encoder.encode(text).byteLength,
        async (span) => {
          if (exceedsClientFrameLimit(text)) {
            span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'frame_too_large');
            ws.close(WS_CLOSE.frameTooLarge, 'frame too large');
            return;
          }
          const parsed = parseJsonOrNull(text);
          if (parsed === null) {
            span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'invalid_frame');
            ws.close(WS_CLOSE.invalidFrame, 'invalid JSON frame');
            return;
          }
          await server.peer(meta.id, meta.identity).receive(parsed);
          span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'accepted');
        }
      );
    } finally {
      if (observed) this.flushTelemetry();
    }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    try {
      await this.ensureRestored();
      const routed = this.routeSocket(ws);
      if (routed === null) return;
      const { server, meta } = routed;
      this.wsMeta.delete(ws);
      try {
        await observeRoomError(meta, error, () => {
          this.authority.detach(server, meta.id, meta.topic);
        });
      } finally {
        this.storageFlushes.scheduleModuleFlush(meta.moduleName);
      }
    } finally {
      this.flushTelemetry();
    }
  }

  webSocketClose(ws: WebSocket): void {
    const meta = this.wsMeta.get(ws);
    if (meta === undefined) return;
    this.wsMeta.delete(ws);
    this.authority.detach(
      this.servers.get(meta.moduleName),
      meta.id,
      meta.topic
    );
    this.storageFlushes.scheduleModuleFlush(meta.moduleName);
  }

  private async ensureRestored(): Promise<void> {
    crash.defined(this.ctx.storage, 'DO storage required');
    if (this.restored) return;
    await this.ctx.blockConcurrencyWhile(async () => {
      if (this.restored) return;
      await this.config.ready();
      await restoreHibernatedSockets({
        ctx: this.ctx,
        config: this.config,
        servers: this.servers,
        wsMeta: this.wsMeta,
        createServerLocked: (topic, moduleName) =>
          this.createServerLocked(topic, moduleName),
        sendJson,
      });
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

  private parseModuleQuery(url: URL): RoomModuleName | Response {
    const raw = url.searchParams.get('module')?.trim() ?? '';
    if (raw.length === 0) return errorResponse(400, 'missing module');
    const name = parseRoomModuleName(raw);
    if (name === null) return errorResponse(400, `invalid module: ${raw}`);
    if (!this.config.modulesByName.has(name))
      return errorResponse(400, `unknown module: ${raw}`);
    return name;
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
    const schedule = await openDoModuleSchedule({
      storage: this.ctx.storage,
      moduleName,
      clock: this.config.clock,
      createId: this.config.createId,
      hub: this.alarmHub,
      topic,
      injectCommand: (cmd) =>
        present(server, 'room server').injectCommand({
          id: cmd.id,
          payload: cmd.payload,
          identity: cmd.identity,
        }),
    });
    server = this.buildRoomServer(
      topic,
      moduleName,
      moduleImpl,
      schedule.handler
    );
    await server.ready;
    await persistModuleTopic(this.ctx.storage, moduleName, topic);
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
    scheduleHandler: AdapterConfig<S, Env>['effectHandlers'][number]
  ): AdapterServer<S> {
    const storage = this.config.createStorage(this.ctx, this._env, moduleName);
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
      effectHandlers: [scheduleHandler, ...effectHandlers],
    });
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
    const { server, identity, identityRaw, clientId, moduleName, topic } = args;
    this.supersedeActorSession(server, identityRaw, clientId);
    const [client, serverWs] = newWebSocketPair();
    const id = this.config.createId();
    const traceparent = serializeTraceContext() ?? null;
    const shared = { identityRaw, clientId, moduleName, topic, traceparent };
    this.wsMeta.set(serverWs, { id, identity, ...shared });
    const schema =
      args.schemaVersion === undefined
        ? {}
        : { schemaVersion: args.schemaVersion };
    const { grants } = args;
    writeRoomSocketAttachment(serverWs, {
      connId: id,
      ...schema,
      ...shared,
      grants,
    });
    server.attach({
      id,
      send: (msg) => sendJson(serverWs, msg),
      actor: { id: identityRaw, clientId },
      grants,
    });
    this.ctx.acceptWebSocket(serverWs, [id, moduleName]);
    const init: WebSocketUpgradeResponseInit = {
      status: 101,
      webSocket: client,
    };
    return new Response(null, init);
  }

  private flushTelemetry(): void {
    this.telemetry.flushWith(this.ctx.waitUntil.bind(this.ctx));
  }

  private supersedeActorSession(
    server: AdapterServer<S>,
    identityRaw: string,
    clientId: string
  ): void {
    const staleIds = server.connectionIdsForActor(identityRaw, clientId);
    for (const connId of staleIds) {
      for (const ws of this.ctx.getWebSockets(connId)) {
        const meta = this.wsMeta.get(ws);
        if (meta === undefined || meta.id !== connId) continue;
        try {
          ws.close(WS_CLOSE.sessionTakenOver, 'session taken over');
        } catch (error: unknown) {
          recordSocketFailure(error, 'supersede');
        }
      }
      server.detach(connId);
    }
  }
}
