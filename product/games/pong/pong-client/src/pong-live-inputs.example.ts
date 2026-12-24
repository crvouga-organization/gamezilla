import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { PongInput } from '@product/pong-shared/pong-state';

export function createPongLiveInputs() {
  const held = new Map<GameSide, PongInput>();
  return {
    set: (side: GameSide, value: PongInput) => held.set(side, value),
    release: () => {
      for (const side of held.keys())
        held.set(side, { kind: 'direction', direction: 0 });
    },
    sample: (tick: number) =>
      [...held].map(([side, value], index) => ({
        tick,
        sequence: tick * 4 + index,
        playerId: side === 'white' ? 'left' : 'right',
        value,
      })),
  };
}
