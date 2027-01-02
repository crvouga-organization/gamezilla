import { afterEach, expect, test } from 'bun:test';
import { Observation } from '@platform/ui-evidence-client/testing';
import { GameSetupMode } from '@product/spaces-client/game-setup-mode';
import { capabilityIdsMap } from '@product/spaces-shared/capability';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import type { SpaceModeDefinition } from '@product/spaces-shared/space-mode';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  deferredGame,
  GAME_ID,
  MODE_ID,
  mountSpaceGames,
  readyGame,
} from './space-games-menu';

afterEach(cleanup);

test('an offline mode module download failure stays inside the space and returns to modes cleanly', async () => {
  const game = deferredGame(() =>
    Promise.reject(
      new Error(
        'Unable to preload CSS for https://app.example/assets/direction-pad-ZtL8uR6k.css'
      )
    )
  );
  const mounted = await mountSpaceGames({ online: false, game });

  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Back to modes' })).toBeTruthy()
  );
  expect(mounted.outerErrors).toEqual([]);
  expect(screen.queryByTestId('root-crash')).toBeNull();
  expect(screen.getByTestId(Handles.spaceClose)).toBeTruthy();

  mounted.cues.length = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Back to modes' }));
  expect(mounted.cues).toEqual(['back']);
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceMode(MODE_ID))).toBeTruthy()
  );
  expect(mounted.browse()).toEqual({ kind: 'home' });
});

test('retrying an offline module import failure opens the mode once connected without crashing', async () => {
  let fail = true;
  const game = deferredGame(() =>
    fail
      ? Promise.reject(new TypeError('Importing a module script failed.'))
      : Promise.resolve({
          Menu: () => <Observation testId="game-ready">Game ready</Observation>,
        })
  );
  const mounted = await mountSpaceGames({
    online: true,
    originPhase: 'unavailable',
    game,
  });

  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  );
  expect(mounted.outerErrors).toEqual([]);

  fail = false;
  mounted.setOriginPhase('available');
  mounted.cues.length = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mounted.cues).toEqual(['retry']);

  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.outerErrors).toEqual([]);
});

test('online module download failures and ordinary errors still reach the root boundary', async () => {
  const onlineDownloadFail = deferredGame(() =>
    Promise.reject(new TypeError('Importing a module script failed.'))
  );
  const first = await mountSpaceGames({
    online: true,
    originPhase: 'available',
    game: onlineDownloadFail,
  });
  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));
  await waitFor(() => expect(screen.getByTestId('root-crash')).toBeTruthy());
  expect(first.outerErrors).toHaveLength(1);
  cleanup();

  const bugFail = deferredGame(() =>
    Promise.reject(new Error('Unexpected game bug'))
  );
  const second = await mountSpaceGames({ online: false, game: bugFail });
  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));
  await waitFor(() => expect(screen.getByTestId('root-crash')).toBeTruthy());
  expect(second.outerErrors).toHaveLength(1);
});

async function pickBeforeSync(online: boolean) {
  const mounted = await mountSpaceGames({ online, game: readyGame() });
  mounted.room.setSynced(false);
  flush();
  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.browse()).toEqual({
    kind: 'mode',
    screen: MODE_ID,
    game: GAME_ID,
  });
  return mounted;
}

test('a mode picked before the space room syncs opens at once and reaches the room once it syncs', async () => {
  const mounted = await pickBeforeSync(true);
  expect(mounted.room.selections).toEqual([]);
  mounted.room.setSynced(true);
  await waitFor(() => expect(mounted.room.selections).toEqual([GAME_ID]));
  await waitFor(() => expect(mounted.browse()).toEqual({ kind: 'room' }));
  expect(screen.getByTestId('game-ready')).toBeTruthy();
});

test('a mode picked once the space room has synced goes straight to the room', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
  });

  fireEvent.click(screen.getByTestId(Handles.spaceMode(MODE_ID)));

  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.room.selections).toEqual([GAME_ID]);
  expect(mounted.browse()).toEqual({ kind: 'room' });
});

test('an offline choice reaches the local room before play and is not repeated on sync', async () => {
  const mounted = await pickBeforeSync(false);
  expect(mounted.room.selections).toEqual([GAME_ID]);
  mounted.room.setSynced(true);
  mounted.setOnline(true);
  await waitFor(() => expect(mounted.browse()).toEqual({ kind: 'room' }));
  expect(mounted.room.selections).toEqual([GAME_ID]);
});

test('a loaded mode gains and loses related family variants without reopening', async () => {
  let mounts = 0;
  const botMode: SpaceModeDefinition = {
    id: 'vs-bot',
    order: 10,
    group: 'play',
    subject: 'automation',
    label: () => 'Play a bot',
    requiredCapabilities: ['vs-bot'],
    offlineCapable: true,
    Render: () => {
      mounts++;
      return <GameSetupMode activity="vs-bot" />;
    },
  };
  const game: GameClientDefinition = {
    id: GAME_ID,
    title: 'Crate Puzzle',
    players: 1,
    bots: true,
    family: GAME_ID,
    mode: { game: 'Crate Puzzle', name: 'Solo' },
    capabilities: capabilityIdsMap(['vs-bot']),
    modes: [botMode],
  };
  const mounted = await mountSpaceGames({ online: true, game });
  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));
  await waitFor(() => expect(mounts).toBe(1));
  expect(screen.queryByRole('radiogroup')).toBeNull();
  mounted.setGames([
    game,
    {
      ...game,
      id: 'crate-duo',
      family: GAME_ID,
      mode: { game: 'Crate Puzzle', name: 'Duo' },
    },
  ]);
  flush();
  expect(screen.getByRole('radio', { name: 'Duo' })).toBeTruthy();
  mounted.setGames([game]);
  flush();
  expect(screen.queryByTestId(Handles.gameModes)).toBeNull();
  expect(mounts).toBe(1);
  expect(mounted.outerErrors).toEqual([]);
});
