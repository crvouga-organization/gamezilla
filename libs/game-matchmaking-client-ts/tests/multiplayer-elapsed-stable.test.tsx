import { afterEach, expect, test } from 'bun:test';
import { MultiplayerWaiting } from '@libs/game-matchmaking-client-ts/multiplayer-waiting';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { games } from '@pkgs/game-ui-client-ts/fixtures/game-ids';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

// regression: matchmaking-timer-shifts-layout
test('each tick of the search timer is a fresh run of text, not words edited in place', () => {
  const [seconds, setSeconds] = createSignal(9);
  renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
      <MultiplayerWaiting
        search={{
          players: 2,
          gameName: 'Chess',
          gameId: games.chess,
          timeControl: null,
          seconds: seconds(),
        }}
      />
    </TaskContext>
  ));
  const before = screen.getByTestId('multiplayer-waiting-seconds');
  setSeconds(10);
  flush();
  const after = screen.getByTestId('multiplayer-waiting-seconds');
  expect(after.textContent).toBe('10');
  expect(after).not.toBe(before);
});
