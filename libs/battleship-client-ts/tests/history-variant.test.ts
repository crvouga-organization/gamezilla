import { expect, test } from 'bun:test';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { battleshipPresentation } from '../src/battleship-presentation';

test('fleet setup is unnecessary to distinguish all four public modes', () => {
  const labels = (['classic', 'streak', 'arcade', 'combo'] as const).map(
    (mode) =>
      battleshipPresentation.historyVariant?.(
        encodeBattleshipPosition([], mode)
      )
  );
  expect(labels).toEqual([
    'Classic',
    'Play again on a hit',
    'Arcade · one round per turn',
    'Arcade · play again on a hit',
  ]);
});
