import { expect, test } from 'bun:test';
import { BattleshipBoard } from '@libs/battleship-client-ts/battleship-board';
import { CELLS } from '@libs/battleship-shared-ts/battleship-board';
import { BATTLESHIP_PREFIX } from '@libs/battleship-shared-ts/battleship-position';
import { LobbyExample } from '@pkgs/game-ui-client-ts/testing';
import { byTestId, renderBoard } from './render';

// regression: battleship-lobby-picture-collapses
test('as a lobby’s picture the game is one side’s waters, with nothing to press', () => {
  const { container } = renderBoard(() => (
    <LobbyExample>
      <BattleshipBoard
        position={BATTLESHIP_PREFIX}
        orientation="white"
        interactive={false}
        sound={false}
        syncKey={0}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        testId="picture"
        onAction={() => undefined}
      />
    </LobbyExample>
  ));
  expect(
    container.querySelectorAll('[data-component="CellGridBoard"]')
  ).toHaveLength(1);
  expect(container.querySelector('[data-component="PairedPanels"]')).toBeNull();
  expect(
    container.querySelector('[data-component="SegmentedControl"]')
  ).toBeNull();
  expect(byTestId('picture').getAttribute('aria-label')).toBe(
    'Blue fleet waters'
  );
  for (const cell of CELLS) expect(byTestId(`picture-${cell}`)).not.toBeNull();
});
