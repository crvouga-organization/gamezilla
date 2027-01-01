import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { chessPuzzleFeedClient } from '@product/chess-puzzle-client/chess-puzzle-feed-client';
import { Loading } from 'solid-js';
import { chessGameClient } from '../src/chess-game-client';
import { ChessSettingsPreview } from '../src/chess-settings';

test('the chess menu prepares the appearance sample and the first saved puzzle board', async () => {
  await chessGameClient.preloadMenu();
  const board = chessPuzzleFeedClient.Board;
  const view = renderWithI18n(() => (
    <Loading fallback="Downloading chess">
      <ChessSettingsPreview
        read={(name) => (name === 'piece-set' ? 'neo' : 'ocean')}
      />
    </Loading>
  ));
  expect(view.queryByText('Downloading chess')).toBeNull();
  expect(view.getByTestId('chess-look').dataset['look']).toBe('ocean neo');
  expect(
    'isLoaded' in board &&
      typeof board.isLoaded === 'function' &&
      board.isLoaded()
  ).toBe(true);
});
