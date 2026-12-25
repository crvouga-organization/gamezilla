import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, playSeat, status } from './frame-fixture';

afterEach(cleanup);

const watched = (changes: Partial<ReturnType<typeof frameProps>> = {}) =>
  frameProps({
    phase: 'active',
    viewerSide: null,
    play: FRAME_NO_PLAY,
    status: status({
      actor: 'none',
      description: 'avery to play a club.',
      plainTurn: false,
    }),
    table: {
      shape: 'strip',
      near: playSeat('white', 'avery', { deciding: true }),
      others: [playSeat('black', 'jordan')],
    },
    ...changes,
  });

// regression: watcher-of-own-words-game-not-told-watching
test.each([390, 1440] as const)(
  'at %ipx a watcher of a game with its own turn words reads that they are watching',
  (width) => {
    mountFrame(() => watched(), width);
    const line = screen.getByTestId('game-session-watching');
    expect(line.textContent).toBe("You're watching. avery to play a club.");
    expect(line.closest('[data-stage-status]')).not.toBeNull();
    expect(line.closest('.sr-only, [aria-hidden="true"]')).toBeNull();
  }
);

test('a watcher without a connection reads that instead of a turn that may be over', () => {
  mountFrame(() => watched({ connection: 'needed' }));
  expect(screen.queryByTestId('game-session-watching')).toBeNull();
  expect(
    screen.getByTestId('game-session-connection-needed').textContent
  ).toContain('connection');
});

test('WatchingLine remounts its title line when record.turns changes while description stays unchanged', () => {
  const [turns, setTurns] = createSignal(false);
  mountFrame(
    () =>
      watched({
        record: {
          moveHeading: '',
          earlier: [],
          selection: 'live',
          turns: turns(),
          moves: [],
          movers: [],
          perTurn: 2,
          displayedPly: 0,
          error: '',
          history: false,
          outline: [],
        },
      }),
    390
  );
  const words = screen.getByTestId('game-session-watching');
  const firstLine = words.querySelector('[data-turn-pill-line="title"]');
  expect(firstLine?.textContent).toBe('avery to play a club.');

  setTurns(true);
  flush();

  const nextLine = screen
    .getByTestId('game-session-watching')
    .querySelector('[data-turn-pill-line="title"]');
  expect(nextLine?.textContent).toBe("You're watching. avery to play a club.");
  expect(nextLine).not.toBe(firstLine);
});
