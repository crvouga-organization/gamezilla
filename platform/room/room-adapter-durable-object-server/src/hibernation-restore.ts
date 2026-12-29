import { Assert } from '@platform/assert-shared/assert';
import type { ResolvedAdapterConfig } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import type { RoomSocketAttachment } from '@platform/room-adapter-durable-object-shared/socket-attachment';
import { readRoomSocketAttachment } from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import type { RoomServer } from '@platform/room-server/room-server';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModuleName,
  RoomState,
} from '@platform/room-shared/types';

const crash: Assert = Assert.crash();

export const WS_CLOSE_SESSION_LOST = 1011;
const WS_CLOSE_SERVICE_RESTART = 1012;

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
