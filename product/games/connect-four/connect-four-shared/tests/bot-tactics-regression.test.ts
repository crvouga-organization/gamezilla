import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  dropDisc,
  newConnectFour,
} from '@product/connect-four-shared/connect-four';
import { chooseConnectFourColumn } from '@product/connect-four-shared/connect-four-bot';

// regression: connect-four-bot-misses-immediate-defense
test.each(['easy', 'medium', 'hard'] as const)(
  '%s blocks the vertical threat after the reduced nightly sequence',
  (difficulty) => {
    let game = newConnectFour();
    for (const column of [4, 6, 0, 6, 2, 3, 4, 6]) {
      const next = dropDisc(game, column);
      expect(next).not.toBeNull();
      game = present(next, 'next');
    }
    const before = JSON.stringify(game);
    expect(chooseConnectFourColumn(game, difficulty, () => 0)).toBe(6);
    expect(JSON.stringify(game)).toBe(before);
  }
);
