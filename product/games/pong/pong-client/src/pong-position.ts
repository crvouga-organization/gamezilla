import { pongPositionCodec } from '@product/pong-shared/pong-game';
import type { PongState } from '@product/pong-shared/pong-state';

function positionReader(): (position: string) => PongState | null {
  let latest: { position: string; state: PongState } | undefined;
  return (position) => {
    if (latest?.position === position) return latest.state;
    const state = pongPositionCodec.decode(position);
    if (state !== null) latest = { position, state };
    return state;
  };
}

export const readPosition = positionReader();
