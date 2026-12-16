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
  const [seconds, setSeconds] = createSignal(0);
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
  const beforeNumber = screen.getByTestId('multiplayer-waiting-seconds');
  const beforeWrapper = beforeNumber.parentElement;
  const beforeUnitNode = beforeNumber.nextSibling;
  expect(beforeWrapper?.textContent).toBe('0 seconds');

  setSeconds(1);
  flush();
  const afterOneNumber = screen.getByTestId('multiplayer-waiting-seconds');
  const afterOneWrapper = afterOneNumber.parentElement;
  const afterOneUnitNode = afterOneNumber.nextSibling;
  expect(afterOneWrapper?.textContent).toBe('1 second');
  expect(afterOneNumber).not.toBe(beforeNumber);
  expect(afterOneWrapper).not.toBe(beforeWrapper);
  expect(afterOneUnitNode).not.toBe(beforeUnitNode);

  setSeconds(10);
  flush();
  const afterTenNumber = screen.getByTestId('multiplayer-waiting-seconds');
  expect(afterTenNumber.textContent).toBe('10');
  expect(afterTenNumber).not.toBe(afterOneNumber);
  expect(afterTenNumber.parentElement).not.toBe(afterOneWrapper);
});
