import { expect, test } from 'bun:test';
import { GameActionBar } from '@platform/game-ui-client/game-action-bar';
import { render } from '@solidjs/testing-library';

test('a destructive command comes after every helper, whatever order the game wrote them in', () => {
  const mounted = render(() => (
    <GameActionBar
      aria-label="Game actions"
      items={[{ id: 'hint', label: 'Hint', testId: 'hint', onPress: () => {} }]}
    >
      <button type="button" data-intent="danger">
        Resign
      </button>
      <button type="button">Moves</button>
      <button type="button" data-intent="danger">
        Cancel game
      </button>
      <button type="button">History</button>
    </GameActionBar>
  ));
  try {
    const group = mounted.container.querySelector('[role="group"]');
    const words = [...(group?.children ?? [])].map((node) =>
      node.textContent.trim()
    );
    expect(words.slice(-4)).toEqual([
      'Moves',
      'History',
      'Resign',
      'Cancel game',
    ]);
  } finally {
    mounted.unmount();
  }
});
