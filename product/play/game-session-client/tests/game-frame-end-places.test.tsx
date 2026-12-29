import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, playSeat, record } from './frame-fixture';
import { over } from './frame-place-fixture';

afterEach(cleanup);

function barButtons(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-component="GameCommandBar"] button'
    ),
  ];
}

const barWords = () => barButtons().map((button) => button.textContent);

// regression: ending-a-game-moves-the-command-bar
test('when a game ends under the player, every command keeps its place', async () => {
  const [ended, setEnded] = createSignal(false);
  mountFrame(() =>
    ended()
      ? frameProps({ phase: 'completed', play: FRAME_NO_PLAY })
      : frameProps()
  );
  const playing = barWords();
  expect(playing.length).toBeGreaterThan(2);

  setEnded(true);
  await Promise.resolve();

  expect(barWords()).toEqual(playing);
  for (const spent of ['offer', 'resign'])
    expect(screen.getByTestId(`game-session-${spent}-spent`)).toHaveProperty(
      'disabled',
      true
    );
});

test("no command joins a phone's bar between the end of a game and its result", async () => {
  const page = document.documentElement;
  Object.defineProperty(page, 'clientWidth', {
    configurable: true,
    value: 390,
  });
  try {
    const [ended, setEnded] = createSignal(false);
    const moves = ['1', '2', '3'];
    mountFrame(() =>
      ended()
        ? frameProps({
            phase: 'completed',
            play: FRAME_NO_PLAY,
            record: record(moves),
          })
        : frameProps({ record: record(moves, { history: false }) })
    );
    expect(barWords()).toEqual(['Draw', 'Resign']);

    setEnded(true);
    await Promise.resolve();

    expect(barWords()).toEqual(['Draw', 'Resign']);
  } finally {
    Reflect.deleteProperty(page, 'clientWidth');
  }
});

test('a game that was never offered those answers shows none spent', async () => {
  mountFrame(() => frameProps({ phase: 'completed', play: FRAME_NO_PLAY }));
  await Promise.resolve();
  expect(screen.queryByTestId('game-session-offer-spent')).toBeNull();
  expect(screen.queryByTestId('game-session-resign-spent')).toBeNull();
});

// regression: ending-a-bot-game-moves-the-command-bar
test('when a game against bots ends, every command keeps its place', async () => {
  const [ended, setEnded] = createSignal(false);
  const companion = { line: null, canHint: true, onHint: () => undefined };
  mountFrame(
    () =>
      ended()
        ? frameProps({
            phase: 'completed',
            play: FRAME_NO_PLAY,
            companion: null,
          })
        : frameProps({
            play: { ...FRAME_NO_PLAY, canResign: true },
            companion,
          }),
    390,
    'vs-bot'
  );
  const playing = barWords();
  expect(playing.length).toBeGreaterThan(2);

  setEnded(true);
  await Promise.resolve();

  expect(barWords()).toEqual(playing);
  for (const spent of ['play-bots-hint', 'game-session-resign'])
    expect(screen.getByTestId(`${spent}-spent`)).toHaveProperty(
      'disabled',
      true
    );
});

// regression: ending-a-bot-game-moves-the-command-bar
test('a bot game won while the move was still sending keeps Resign in place', async () => {
  const [ended, setEnded] = createSignal(false);
  mountFrame(
    () =>
      ended()
        ? frameProps({ phase: 'completed', play: FRAME_NO_PLAY })
        : frameProps({ play: { ...FRAME_NO_PLAY, heldResign: true } }),
    390,
    'vs-bot'
  );
  const playing = barWords();

  setEnded(true);
  await Promise.resolve();

  expect(barWords()).toEqual(playing);
});

// regression: watcher-status-line-leaves-the-band-at-game-end
test.each(['vs-bot', 'vs-human'] as const)(
  'a device that only watches a %s game keeps the status line in its band when the game ends',
  async (mode) => {
    const [ended, setEnded] = createSignal(false);
    const watched = frameProps();
    mountFrame(
      () =>
        ended()
          ? {
              ...over(),
              table: {
                shape: 'strip',
                near: playSeat('white', 'avery'),
                others: [playSeat('black', 'jordan')],
              },
            }
          : watched,
      390,
      mode,
      'mirror'
    );
    const band = () => document.querySelector('[data-stage-status]');
    expect(band()?.textContent).toContain('avery to move.');

    setEnded(true);
    flush();
    await Promise.resolve();

    expect(band()?.textContent).toContain('Second side wins by resignation.');
  }
);

// regression: watcher-status-line-leaves-the-band-when-paused
test.each(['vs-bot', 'vs-human'] as const)(
  'a device that only watches a %s game keeps the status line in its band when the session pauses',
  async (mode) => {
    const [paused, setPaused] = createSignal(false);
    const watched = frameProps();
    mountFrame(() => watched, 390, mode, { access: 'mirror', paused });
    const band = () => document.querySelector('[data-stage-status]');
    expect(band()?.textContent).toContain('avery to move.');

    setPaused(true);
    flush();
    await Promise.resolve();

    expect(band()?.textContent).toContain('avery to move.');
  }
);

test('a spectator on their first game keeps Focus board in place when the game ends and history appears', async () => {
  const [ended, setEnded] = createSignal(false);
  mountFrame(
    () =>
      frameProps({
        viewerSide: null,
        phase: ended() ? 'completed' : 'active',
        play: FRAME_NO_PLAY,
        record: record([], { history: ended() }),
      }),
    390,
    'vs-bot',
    true
  );
  const playing = barWords();
  const focus = screen.getByTestId('space-focus-board');
  expect(playing).toEqual(['Focus board']);

  setEnded(true);
  flush();
  await Promise.resolve();

  expect(barWords()).toEqual(playing);
  expect(screen.getByTestId('space-focus-board')).toBe(focus);
});

// regression: readonly-turn-status-shifts-history-strip
test.each(['vs-bot', 'vs-human'] as const)(
  'a read-only %s device renders its turn line inside a fixed-width turn pill so player names never shift the move strip',
  (mode) => {
    const watched = frameProps();
    mountFrame(() => watched, 390, mode, 'mirror');
    const band = document.querySelector('[data-stage-status]');
    expect(band?.querySelector('[data-turn-pill]')).not.toBeNull();
    expect(band?.textContent).toContain('avery to move.');
  }
);
