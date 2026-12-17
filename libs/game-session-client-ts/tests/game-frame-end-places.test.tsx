import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';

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

test('a game that was never offered those answers shows none spent', async () => {
  mountFrame(() => frameProps({ phase: 'completed', play: FRAME_NO_PLAY }));
  await Promise.resolve();
  expect(screen.queryByTestId('game-session-offer-spent')).toBeNull();
  expect(screen.queryByTestId('game-session-resign-spent')).toBeNull();
});
