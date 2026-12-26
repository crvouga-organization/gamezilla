import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, playSeat } from './frame-fixture';

afterEach(cleanup);

const botTable = (stat: { label: string; value: string } | null) => ({
  shape: 'strip' as const,
  near: playSeat('white', 'avery', { deciding: true, stat }),
  others: [
    playSeat('black', 'Bot (hard)', {
      holder: { kind: 'bot' as const, level: 'hard' as const },
      stat,
    }),
  ],
});

// regression: bot-game-seats-pop-in-and-shift-board
test('a bot game shows both seats before anything is captured, and the same seats once a figure appears', () => {
  const [stat, setStat] = createSignal<{
    label: string;
    value: string;
  } | null>(null);
  mountFrame(
    () =>
      frameProps({
        play: { ...FRAME_NO_PLAY, canResign: true },
        table: botTable(stat()),
      }),
    390,
    'vs-bot'
  );
  const near = screen.getByTestId('game-session-seat-near');
  const bot = screen.getByTestId('game-session-black');
  expect(near.textContent).toContain('avery');
  expect(bot.textContent).toContain('Bot (hard)');
  expect(screen.queryByTestId('game-session-opponent')).toBeNull();
  setStat({ label: 'Material', value: '+1' });
  flush();
  expect(screen.getByTestId('game-session-seat-near')).toBe(near);
  expect(screen.getByTestId('game-session-black')).toBe(bot);
  setStat(null);
  flush();
  expect(screen.getByTestId('game-session-seat-near')).toBe(near);
  expect(screen.getByTestId('game-session-black')).toBe(bot);
});
