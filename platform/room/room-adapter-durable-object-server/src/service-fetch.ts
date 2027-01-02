import type { RoomServiceReadyContext } from '@platform/room-adapter-durable-object-shared/adapter-base-types';
import {
  readRoomSocketAttachment,
  readRoomSocketHeader,
  writeRoomSocketAttachment,
} from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import {
  disconnectServiceIdentity,
  handleRoomServiceBody,
  isAuthorityServiceRequest,
  parseRoomServiceRequest,
} from '@platform/room-server/handle-room-service';
import type { RoomServer } from '@platform/room-server/room-server';
import { ROOM_WITHDRAWN_IDENTITY } from '@platform/room-shared/service-identity';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModuleName,
  RoomState,
} from '@platform/room-shared/types';
import type { WsMeta } from './hibernation-restore';

type RoomServiceFetchDeps<S extends RoomState> = {
  readonly ctx: DurableObjectInstanceState;
  readonly servers: ReadonlyMap<
    RoomModuleName,
    RoomServer<S, RoomCommandPayload, RoomEvent, string>
  >;
  readonly wsMeta: WeakMap<WebSocket, WsMeta<string>>;
  readonly serviceIdentity: string;
  readonly hasAuthorityGrants: (grants: readonly string[]) => boolean;
  readonly onAuthorityLost?: (topic: string) => void;
  readonly ensureRestored: () => Promise<void>;
  readonly ensureReady: () => Promise<void>;
  readonly needsReady: (context: RoomServiceReadyContext) => boolean;
  readonly getOrCreateServer: (
    topic: string,
    moduleName: RoomModuleName
  ) => Promise<RoomServer<S, RoomCommandPayload, RoomEvent, string>>;
  readonly flushStorage?: (moduleName: RoomModuleName) => Promise<void>;
  readonly onCommandHandled?: (() => void) | undefined;
  readonly onAfterDisconnect?: (() => void) | undefined;
};

function hasMatchingSocket(
  ctx: DurableObjectInstanceState,
  moduleName: RoomModuleName,
  identity: string | null
): boolean {
  for (const socket of ctx.getWebSockets(String(moduleName))) {
    if (identity === null) return true;
    if (readRoomSocketHeader(socket)?.note.identityRaw === identity)
      return true;
  }
  return false;
}

function hasMatchingAuthoritySocket(
  ctx: DurableObjectInstanceState,
  moduleName: RoomModuleName,
  hasAuthorityGrants: (grants: readonly string[]) => boolean
): boolean {
  for (const socket of ctx.getWebSockets(String(moduleName))) {
    const attached = readRoomSocketHeader(socket);
    if (attached !== null && hasAuthorityGrants(attached.note.grants))
      return true;
  }
  return false;
}

function disconnectSockets(
  ctx: DurableObjectInstanceState,
  wsMeta: WeakMap<WebSocket, WsMeta<string>>,
  moduleName: RoomModuleName,
  identity: string | null
): boolean {
  let removed = false;
  for (const socket of ctx.getWebSockets(String(moduleName))) {
    const attached = readRoomSocketAttachment(socket);
    if (identity !== null && attached?.identityRaw !== identity) continue;
    if (attached !== null)
      writeRoomSocketAttachment(socket, {
        ...attached,
        identityRaw: ROOM_WITHDRAWN_IDENTITY,
        grants: [],
        traceparent: null,
      });
    removed = wsMeta.delete(socket) || removed;
    socket.close(4001, 'Space access ended');
  }
  return removed;
}

function serviceReadyContext(
  moduleName: RoomModuleName,
  body: Record<string, unknown>
): RoomServiceReadyContext {
  const operation =
    typeof body['operation'] === 'string' ? body['operation'] : '';
  const payload = body['payload'];
  const commandType =
    typeof payload === 'object' &&
    payload !== null &&
    'type' in payload &&
    typeof payload.type === 'string'
      ? payload.type
      : undefined;
  return commandType === undefined
    ? { moduleName, operation }
    : { moduleName, operation, commandType };
}

function coldServiceShortcut<S extends RoomState>(
  body: Record<string, unknown>,
  moduleName: RoomModuleName,
  deps: RoomServiceFetchDeps<S>
): Response | null {
  if (isAuthorityServiceRequest(body)) {
    const server = deps.servers.get(moduleName);
    if (server !== undefined)
      return Response.json({ authority: server.hasAuthority() });
    return Response.json({
      authority: hasMatchingAuthoritySocket(
        deps.ctx,
        moduleName,
        deps.hasAuthorityGrants
      ),
    });
  }
  const disconnect = disconnectServiceIdentity(body);
  if (disconnect === null) return null;
  if (!disconnect.valid) return new Response(null, { status: 400 });
  if (
    !deps.servers.has(moduleName) &&
    !hasMatchingSocket(deps.ctx, moduleName, disconnect.identity)
  )
    return new Response(null, { status: 204 });
  return null;
}

function shouldFlushAfterService(
  operation: unknown,
  seqBefore: number,
  seqAfter: number,
  disconnected: boolean
): boolean {
  if (disconnected) return true;
  if (operation === 'send') return seqAfter !== seqBefore;
  return true;
}

export async function handleDoRoomServiceFetch<S extends RoomState>(
  request: Request,
  moduleName: RoomModuleName,
  topic: string,
  deps: RoomServiceFetchDeps<S>
): Promise<Response> {
  const parsed = await parseRoomServiceRequest(request);
  if (!parsed.ok) return parsed.response;
  const shortcut = coldServiceShortcut(parsed.body, moduleName, deps);
  if (shortcut !== null) return shortcut;
  if (deps.needsReady(serviceReadyContext(moduleName, parsed.body))) {
    await deps.ensureReady();
  }
  await deps.ensureRestored();
  const server = await deps.getOrCreateServer(topic, moduleName);
  const hadAuthority = server.hasAuthority();
  const seqBefore = server.lastSeq;
  let disconnected = false;
  if (parsed.body['operation'] === 'send') deps.onCommandHandled?.();
  const response = await handleRoomServiceBody(parsed.body, server, {
    identity: deps.serviceIdentity,
    disconnect: (identity) => {
      if (disconnectSockets(deps.ctx, deps.wsMeta, moduleName, identity)) {
        disconnected = true;
        deps.onAfterDisconnect?.();
      }
    },
  });
  if (
    shouldFlushAfterService(
      parsed.body['operation'],
      seqBefore,
      server.lastSeq,
      disconnected
    )
  ) {
    await deps.flushStorage?.(moduleName);
  }
  if (hadAuthority && !server.hasAuthority()) {
    deps.onAuthorityLost?.(topic);
  }
  return response;
}
