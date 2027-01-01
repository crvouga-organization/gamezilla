import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import { GameReference } from '@product/collab-ui-client/space-directory';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { cleanup, render } from '@solidjs/testing-library';

const PHONE = { width: 390, height: 844 };
afterEach(cleanup);

test('a game picture and a directory row have the same inline art on the first paint', () => {
  const { container } = render(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <GamePicture game={games.quoridor} />
      <GameReference gameId={games.quoridorHill} />
      <GamePicture game={games.quoridorFour} />
    </TaskContext>
  ));
  const pictures = container.querySelectorAll(
    '[data-component="GameTile"] svg[data-art]'
  );
  expect(pictures).toHaveLength(3);
  expect(
    new Set(Array.from(pictures, (picture) => picture.outerHTML)).size
  ).toBe(1);
  expect(container.querySelectorAll('[data-size="md"]')).toHaveLength(3);
  expect(container.querySelector('img, canvas')).toBeNull();
});

test('an unknown game holds its square without borrowing a registered identity', () => {
  const { container } = render(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <GamePicture game="unknown" />
    </TaskContext>
  ));
  const picture = container.querySelector('[data-component="GameTile"]');
  expect(picture?.querySelector('svg')).not.toBeNull();
  expect(picture?.querySelector('[data-art]')).toBeNull();
  expect(picture?.getAttribute('data-size')).toBe('md');
});
