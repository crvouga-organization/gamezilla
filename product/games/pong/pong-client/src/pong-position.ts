import { pongPositionCodec } from '@libs/pong-shared-ts/pong-game';
import type { PongState } from '@libs/pong-shared-ts/pong-state';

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
