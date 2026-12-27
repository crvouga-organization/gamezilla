import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import { useHostClosedNotice } from '@product/game-session-client/host-closed-notice';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const table = newGameSession({
  id: 'table',
  creator: 'alice',
  position: 'start',
});

function closed(game: GameSession | null, me: string) {
  let tell = () => {};
  const time = createHarnessClock();
  const Notice = () => {
    tell = useHostClosedNotice({ game: () => game, me: () => me });
    return null;
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <InteractionHost scope="simulation">
        <Notice />
      </InteractionHost>
    </ClockProvider>
  ));
  tell();
  flush();
  return screen.queryByTestId('game-session-host-closed');
}

// regression: closed-table-unexplained
test('a friend whose table the host closed is told why they are back at the menu', () => {
  expect(closed(table, 'bob')?.textContent).toContain(
    'The host closed this game before it started.'
  );
});

test.each([
  ['the host themselves', table, 'alice'],
  ['a tournament pairing', { ...table, tournamentPairing: 'cup' }, 'bob'],
  ['nobody at a table', null, 'bob'],
] as const)('%s is not told', (_who, game, me) => {
  expect(closed(game, me)).toBeNull();
});
