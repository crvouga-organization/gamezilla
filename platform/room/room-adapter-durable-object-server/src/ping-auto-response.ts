import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';

const PING_FRAME_TEXT = '{"v":1,"kind":"ping"}';
const PONG_FRAME_TEXT = '{"v":1,"kind":"pong"}';

declare const WebSocketRequestResponsePair:
  | (new (
      request: string,
      response: string
    ) => unknown)
  | undefined;

export function installPingAutoResponse(ctx: DurableObjectInstanceState): void {
  if (typeof WebSocketRequestResponsePair === 'undefined') return;
  ctx.setWebSocketAutoResponse?.(
    new WebSocketRequestResponsePair(PING_FRAME_TEXT, PONG_FRAME_TEXT)
  );
}
