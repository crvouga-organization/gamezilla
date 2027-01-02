import { afterEach, expect, test } from 'bun:test';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  GAME_ID,
  MODE_ID,
  mountSpaceGames,
  readyGame,
} from './space-games-menu';

afterEach(cleanup);

test('a mode opens and stays open while the space connects and this device cannot save', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    storageFull: true,
  });
  mounted.room.setSynced(false);
  flush();

  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));
  await waitFor(() =>
    expect(screen.queryByTestId('game-ready')).not.toBeNull()
  );

  expect(screen.queryByTestId('game-ready')).not.toBeNull();
  expect(mounted.room.selections).toEqual([]);

  mounted.room.setSynced(true);
  await waitFor(() => expect(mounted.room.selections).toEqual([GAME_ID]));
  expect(mounted.room.screens).toEqual([MODE_ID]);
  expect(screen.queryByTestId('game-ready')).not.toBeNull();
});
