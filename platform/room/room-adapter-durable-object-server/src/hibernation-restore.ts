import { Assert } from '@platform/assert-shared/assert';
import type { ResolvedAdapterConfig } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import type { RoomSocketAttachment } from '@platform/room-adapter-durable-object-shared/socket-attachment';
import { readRoomSocketAttachment } from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import type { RoomServer } from '@platform/room-server/room-server';
import { sessionGrantValid } from '@platform/room-server/session-grant';
import { emitTamperRefusal } from '@platform/room-shared/room-server-types';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModuleName,
  RoomState,
} from '@platform/room-shared/types';

const crash: Assert = Assert.crash();

export const WS_CLOSE_SESSION_LOST = 1011;
const WS_CLOSE_SERVICE_RESTART = 1012;
export const WS_CLOSE_SESSION_EXPIRED = 4001;

export function hasActiveSessionGrant(
  grants: readonly string[],
  nowMs: number
): boolean {
  if (sessionGrantValid(grants, nowMs)) return true;
  emitTamperRefusal({
    code: 'session_expired_upgrade',
    layer: 'adapter',
    reason: 'refused WebSocket upgrade with expired session grant',
  });
  return false;
}

export type CheckedUpgrade = {
  readonly topic: string;
  readonly moduleName: RoomModuleName;
  readonly schemaVersion: string | undefined;
};

export function closeSupersededSockets<S extends RoomState>(args: {
  readonly ctx: DurableObjectInstanceState;
  readonly wsMeta: WeakMap<WebSocket, WsMeta<string>>;
  readonly server: RoomServer<S, RoomCommandPayload, RoomEvent, string>;
  readonly identityRaw: string;
  readonly clientId: string;
  readonly onFailure: (error: unknown, op: string) => void;
}): void {
  const { ctx, wsMeta, server, identityRaw, clientId, onFailure } = args;
  const staleIds = server.connectionIdsForActor(identityRaw, clientId);
  for (const connId of staleIds) {
    for (const ws of ctx.getWebSockets(connId)) {
      const meta = wsMeta.get(ws);
      if (meta === undefined || meta.id !== connId) continue;
      try {
        ws.close(4000, 'session taken over');
      } catch (error: unknown) {
        onFailure(error, 'supersede');
      }
    }
    server.detach(connId);
  }
}

export function validateUpgradeMeta<S extends RoomState, Env>(args: {
  readonly request: Request;
  readonly url: URL;
  readonly config: ResolvedAdapterConfig<
    S,
    RoomCommandPayload,
    RoomEvent,
    string,
    Env
  >;
  readonly errorResponse: (status: number, message: string) => Response;
  readonly parseModuleQuery: (
    url: URL,
    modules: ResolvedAdapterConfig<
      S,
      RoomCommandPayload,
      RoomEvent,
      string,
      Env
    >['modulesByName']
  ) => RoomModuleName | Response;
}): CheckedUpgrade | Response {
  const { request, url, config, errorResponse, parseModuleQuery } = args;
  const topic = url.searchParams.get('topic')?.trim() ?? '';
  if (topic.length === 0) return errorResponse(400, 'missing topic');
  const moduleName = parseModuleQuery(url, config.modulesByName);
  if (moduleName instanceof Response) return moduleName;
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
    return errorResponse(426, 'expected WebSocket upgrade');
  const schemaVersion =
    config.modulesByName.get(moduleName)?.connections.schemaVersion;
  if (
    schemaVersion !== undefined &&
    url.searchParams.get('roomSchema') !== schemaVersion
  )
    return errorResponse(426, 'upgrade_required');
  return { topic, moduleName, schemaVersion };
}

export type WsMeta<Identity> = {
  readonly id: string;
  readonly identity: Identity;
  readonly clientId: string;
  readonly identityRaw: string;
  readonly moduleName: RoomModuleName;
  readonly topic: string;
  readonly traceparent: string | null;
};

type Versioned = {
  readonly connections: { readonly schemaVersion?: string };
};

type RestoreDeps<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Env,
> = {
  ctx: DurableObjectInstanceState;
  config: ResolvedAdapterConfig<S, C, E, string, Env>;
  servers: Map<RoomModuleName, RoomServer<S, C, E, string>>;
  wsMeta: WeakMap<WebSocket, WsMeta<string>>;
  createServerLocked: (
    topic: string,
    moduleName: RoomModuleName
  ) => Promise<RoomServer<S, C, E, string>>;
  flushStorage: (moduleName: RoomModuleName) => Promise<void>;
  sendJson: (ws: WebSocket, payload: unknown) => void;
  leaving: WebSocket | undefined;
  leave: (ws: WebSocket) => void;
};

function isOutdated(
  {
    modulesByName,
  }: { readonly modulesByName: ReadonlyMap<RoomModuleName, Versioned> },
  { moduleName, schemaVersion }: RoomSocketAttachment
): boolean {
  const version = modulesByName.get(moduleName)?.connections.schemaVersion;
  return version !== undefined && version !== schemaVersion;
}

async function saveWhatOutdatedAppsHold<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Env,
>(deps: RestoreDeps<S, C, E, Env>, sockets: Iterable<WebSocket>) {
  for (const ws of sockets) {
    const note = readRoomSocketAttachment(ws);
    if (note?.held === undefined || !isOutdated(deps.config, note)) continue;
    await deps.createServerLocked(note.topic, note.moduleName);
    await deps.flushStorage(note.moduleName);
  }
}

async function restoreOneSocket<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Env,
>(deps: RestoreDeps<S, C, E, Env>, ws: WebSocket): Promise<void> {
  const attachment = readRoomSocketAttachment(ws);
  if (attachment === null) {
    ws.close(WS_CLOSE_SESSION_LOST, 'missing socket attachment');
    return;
  }
  if (isOutdated(deps.config, attachment)) {
    ws.close(4002, 'upgrade_required');
    return;
  }
  if (!sessionGrantValid(attachment.grants, deps.config.clock.now())) {
    emitTamperRefusal({
      code: 'session_expired_socket',
      layer: 'adapter',
      reason: 'closing hibernated socket with expired session grant',
    });
    ws.close(WS_CLOSE_SESSION_EXPIRED, 'session expired');
    return;
  }
  const identity = deps.config.parseIdentity(attachment.identityRaw);
  if (identity === null) {
    ws.close(WS_CLOSE_SESSION_LOST, 'unparseable identity after hibernation');
    return;
  }
  await attachRestoredSocket(deps, ws, attachment, identity);
}

async function attachRestoredSocket<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Env,
>(
  deps: RestoreDeps<S, C, E, Env>,
  ws: WebSocket,
  attachment: RoomSocketAttachment,
  identity: string
): Promise<void> {
  const { connId, clientId, moduleName, topic, identityRaw } = attachment;
  const server = await deps.createServerLocked(topic, moduleName);
  crash.ok(
    server.topic === topic,
    'RoomServer topic drifted while restoring hibernated socket',
    { existing: server.topic, requested: topic, moduleName }
  );
  if (server.missesEntries) {
    ws.close(WS_CLOSE_SERVICE_RESTART, 'bring back what you keep');
    return;
  }
  deps.wsMeta.set(ws, {
    id: connId,
    identity,
    identityRaw,
    clientId,
    moduleName,
    topic,
    traceparent: attachment.traceparent,
  });
  if (!server.hasConnection(connId)) {
    server.attach({
      id: connId,
      send: (msg) => deps.sendJson(ws, msg),
      actor: { id: identityRaw, clientId },
      silent: true,
      grants: attachment.grants,
      keepsEntries: attachment.keepsEntries === true,
      close: (code = WS_CLOSE_SESSION_EXPIRED, reason = 'session expired') =>
        ws.close(code, reason),
    });
  }
}

export async function restoreHibernatedSockets<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Env,
>(deps: RestoreDeps<S, C, E, Env>): Promise<void> {
  const { leaving } = deps;
  const sockets = new Set(deps.ctx.getWebSockets());
  if (leaving !== undefined) sockets.add(leaving);
  await saveWhatOutdatedAppsHold(deps, sockets);
  for (const ws of sockets) {
    await restoreOneSocket(deps, ws);
  }
  if (leaving !== undefined) deps.leave(leaving);
  const seen = new Set<RoomServer<S, C, E, string>>();
  for (const server of deps.servers.values()) {
    if (seen.has(server)) continue;
    seen.add(server);
    server.broadcastRoster();
  }
}
