import { isReservedRoomIdentity } from '@pkgs/room-root-shared-ts/service-identity';
import {
  parseRoomModuleName,
  type RoomModuleName,
} from '@pkgs/room-root-shared-ts/types';
import { encodeServerFrame } from '@pkgs/room-root-shared-ts/wire';
import { recordSocketFailure } from './observability';

export const utf8Decoder = new TextDecoder();
export const utf8Encoder = new TextEncoder();

export function parseJsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function errorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function sendJson(ws: WebSocket, payload: unknown): void {
  try {
    ws.send(encodeServerFrame(payload));
  } catch (error: unknown) {
    recordSocketFailure(error, 'send');
  }
}

export function parseUpgradeIdentity(
  request: Request,
  identityHeader: string,
  parseIdentity: (raw: string) => string | null
): { identity: string; identityRaw: string } | Response {
  const identityRaw = request.headers.get(identityHeader)?.trim() ?? '';
  const identity = parseIdentity(identityRaw);
  if (identity === null) {
    return errorResponse(401, 'missing or invalid identity header');
  }
  if (isReservedRoomIdentity(identityRaw)) {
    return errorResponse(403, 'identity is reserved for the room itself');
  }
  return { identity, identityRaw };
}

export function parseModuleQuery(
  url: URL,
  knownModules: ReadonlyMap<RoomModuleName, unknown>
): RoomModuleName | Response {
  const raw = url.searchParams.get('module')?.trim() ?? '';
  if (raw.length === 0) return errorResponse(400, 'missing module');
  const name = parseRoomModuleName(raw);
  if (name === null) return errorResponse(400, `invalid module: ${raw}`);
  if (!knownModules.has(name))
    return errorResponse(400, `unknown module: ${raw}`);
  return name;
}
