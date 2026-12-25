import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame, playSeat } from './frame-fixture';

afterEach(cleanup);

const botTable = (clock: { value: string; active: boolean } | null) => ({
  shape: 'strip' as const,
  near: playSeat('white', 'avery', { deciding: true, clock }),
  others: [
    playSeat('black', 'Bot (hard)', {
      holder: { kind: 'bot', level: 'hard' },
      clock,
    }),
  ],
});

test('a bot game with no seats on the stage still says which bot, and how strong, is across the table', () => {
  mountFrame(
    () =>
      frameProps({
        play: { ...FRAME_NO_PLAY, canResign: true },
        table: botTable(null),
      }),
    390,
    'vs-bot'
  );
  expect(screen.getByTestId('game-session-opponent').textContent).toBe(
    'Against Bot (hard)'
  );
});

test('when the seats are on the stage they name the bot, and the terms do not repeat it', () => {
  mountFrame(
    () =>
      frameProps({
        play: { ...FRAME_NO_PLAY, canResign: true },
        table: botTable({ value: '5:00', active: false }),
      }),
    390,
    'vs-bot'
  );
  expect(screen.queryByTestId('game-session-opponent')).toBeNull();
});
