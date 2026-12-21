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

export function sendJson(ws: WebSocket, payload: unknown): void {
  try {
    ws.send(encodeServerFrame(payload));
  } catch (error: unknown) {
    recordSocketFailure(error, 'send');
  }
}

export function errorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
