import { ATTR } from '@platform/observability-shared/attributes';
import { exceedsClientFrameLimit } from '@platform/room-shared/bounds';
import { isReservedRoomIdentity } from '@platform/room-shared/service-identity';
import {
  parseRoomModuleName,
  type RoomModuleName,
} from '@platform/room-shared/types';
import {
  encodeServerFrame,
  isRealtimeClientFrame,
} from '@platform/room-shared/wire';
import type { WsMeta } from './hibernation-restore';
import { observeRoomMessage, recordSocketFailure } from './observability';
import { countClientCommands } from './room-usage';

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

export async function dispatchIncomingMessage(args: {
  readonly meta: WsMeta<string>;
  readonly message: string | ArrayBuffer;
  readonly ws: WebSocket;
  readonly frameTooLargeCode: number;
  readonly invalidFrameCode: number;
  readonly onCommands: (count: number) => void;
  readonly receive: (parsed: unknown) => Promise<void>;
}): Promise<boolean> {
  const { message, receive } = args;
  const text =
    typeof message === 'string' ? message : utf8Decoder.decode(message);
  const realtime = exceedsClientFrameLimit(text) ? null : parseJsonOrNull(text);
  if (isRealtimeClientFrame(realtime)) {
    try {
      await receive(realtime);
    } catch (error: unknown) {
      recordSocketFailure(error, 'message');
      throw error;
    }
    return false;
  }
  await dispatchStandardFrame({
    meta: args.meta,
    text,
    ws: args.ws,
    frameTooLargeCode: args.frameTooLargeCode,
    invalidFrameCode: args.invalidFrameCode,
    onCommands: args.onCommands,
    receive,
  });
  return true;
}

export async function dispatchStandardFrame(args: {
  readonly meta: WsMeta<string>;
  readonly text: string;
  readonly ws: WebSocket;
  readonly frameTooLargeCode: number;
  readonly invalidFrameCode: number;
  readonly onCommands: (count: number) => void;
  readonly receive: (parsed: unknown) => Promise<void>;
}): Promise<void> {
  const { meta, text, ws, onCommands, receive } = args;
  await observeRoomMessage(
    meta,
    utf8Encoder.encode(text).byteLength,
    async (span) => {
      if (exceedsClientFrameLimit(text)) {
        span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'frame_too_large');
        ws.close(args.frameTooLargeCode, 'frame too large');
        return;
      }
      const parsed = parseJsonOrNull(text);
      if (parsed === null) {
        span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'invalid_frame');
        ws.close(args.invalidFrameCode, 'invalid JSON frame');
        return;
      }
      const commands = countClientCommands(parsed);
      if (commands > 0) onCommands(commands);
      await receive(parsed);
      span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'accepted');
    }
  );
}
