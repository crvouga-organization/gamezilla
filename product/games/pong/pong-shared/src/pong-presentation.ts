import { assert } from '@platform/assert-shared/singleton';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { PongConfig } from './pong-config';
import type { PongState } from './pong-state';

export function createPongPredictionError(config: PongConfig) {
  return (
    predicted: PongState,
    authoritative: PongState,
    side: GameSide
  ): number | null => {
    if (
      predicted.phase !== authoritative.phase ||
      predicted.feedback.points !== authoritative.feedback.points
    )
      return null;
    const paddle = side === 'white' ? 'left' : 'right';
    assert.positive(config.height, 'pong court height must be positive');
    return (
      Math.abs(predicted.paddles[paddle].y - authoritative.paddles[paddle].y) /
      config.height
    );
  };
}
