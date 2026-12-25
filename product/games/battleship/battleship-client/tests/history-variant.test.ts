import { expect, test } from 'bun:test';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { battleshipPresentation } from '../src/battleship-presentation';

test('fleet setup is unnecessary to distinguish the original four modes', () => {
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

test('history keeps salvo, spacing and custom fleet options together', () => {
  const position = encodeBattleshipPosition([], '8.432!salvo-arcade-notouch');
  expect(battleshipPresentation.historyVariant?.(position)).toBe(
    'Arcade · Salvo · No touching · 8×8 · 4–3–2'
  );
  expect(
    battleshipPresentation.historyVariant?.(
      encodeBattleshipPosition([], 'drops')
    )
  ).toBe('Drops · one round per turn');
  expect(
    battleshipPresentation.historyVariant?.(
      encodeBattleshipPosition([], 'streak-drops-notouch')
    )
  ).toBe('Drops · play again on a hit · No touching');
  expect(
    battleshipPresentation.historyVariant?.(
      encodeBattleshipPosition([], '8.432!salvo-drops')
    )
  ).toBe('Drops · Salvo · 8×8 · 4–3–2');
});
