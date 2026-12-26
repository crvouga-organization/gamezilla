import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { useGameSessionChoices } from '@product/game-session-client/use-game-session-choices';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createMemo, createRoot } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

test('Start uses the selected difficulty without another setup step', () => {
  const chosen: string[] = [];
  mountFrame(
    () =>
      frameProps({
        phase: 'none',
        status: null,
        viewerSide: null,
        play: FRAME_NO_PLAY,
        record: null,
        entry: {
          clock: false,
          levels: ['easy', 'medium', 'hard'],
          local: false,
        },
        onStartBots: async (level) => {
          if (level) chosen.push(level);
        },
      }),
    390,
    'vs-bot'
  );
  fireEvent.click(screen.getByTestId('play-bots-difficulty'));
  fireEvent.click(screen.getByTestId('play-bots-difficulty-hard'));
  fireEvent.click(screen.getByTestId('game-session-start'));
  expect(chosen).toEqual(['hard']);
});

test('useGameSessionChoices forwards selected hard difficulty on create', async () => {
  const sent: GameSessionChoice[] = [];
  const { choices, dispose } = createRoot((close) => ({
    dispose: close,
    choices: useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'reference-game',
      current: () => null,
      latest: () => null,
      privateSetup: {
        has: () => false,
        draft: createMemo(() => ''),
        complete: () => true,
      },
      send: async (choice) => {
        sent.push(choice);
        return 'new-game-id';
      },
    }),
  }));
  try {
    await choices.choose({
      operation: 'create',
      mode: 'vs-bot',
      difficulty: 'hard',
    });
    expect(sent).toEqual([
      {
        operation: 'create',
        mode: 'vs-bot',
        difficulty: 'hard',
        game: 'reference-game',
        gameId: null,
        revision: 0,
      },
    ]);
  } finally {
    dispose();
  }
});
