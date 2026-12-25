import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { pongConfig } from '@product/pong-shared/pong-config';
import {
  pongGameShared,
  pongPositionCodec,
} from '@product/pong-shared/pong-game';
import {
  initialPongState,
  parsePongInput,
} from '@product/pong-shared/pong-state';

const driver = present(
  pongGameShared.automation?.continuous,
  'Pong automation'
);
const position = pongPositionCodec.encode(
  initialPongState(pongConfig(), () => 0)
);

for (const strength of ['easy', 'medium', 'hard'] as const) {
  test(`automated ${strength} players hold between reactions and only submit paddle targets`, () => {
    const decisions = Array.from({ length: 9 }, (_, index) => {
      const input = driver.choose(position, 'white', {
        elapsedMs: Math.ceil(index * driver.intervalMs),
        random: () => 0.5,
        strength,
      });
      return input === null ? 'hold' : parsePongInput(input)?.kind;
    });
    expect(decisions).toEqual(
      strength === 'easy'
        ? [
            'target',
            'hold',
            'target',
            'hold',
            'target',
            'target',
            'hold',
            'target',
            'target',
          ]
        : Array.from({ length: 9 }, (): 'target' => 'target')
    );
  });
}
