import { afterEach, expect, mock, test } from 'bun:test';
import type { MatchedGamesLeftView } from '@product/game-matchmaking-client/matchmaking-home-view';
import { games } from '@platform/game-ui-client/fixtures/game-ids';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

function mountLeft(
  gamesLeft: MatchedGamesLeftView | undefined,
  unfinished = false
) {
  return mountScreen({
    stage: 'idle',
    props: {
      gamesLeft,
      ...(unfinished
        ? {
            returnTo: {
              kind: 'matched' as const,
              gameId: games.connectFour,
              href: '/games/connect-four',
              daily: null,
            },
          }
        : {}),
    },
  });
}

test('the last matched games of today are counted beside the search, with the way to unlimited ones', () => {
  for (const [left, said] of [
    [3, '3 free games left today'],
    [1, '1 free game left today'],
  ] as const) {
    const onPress = mock(() => undefined);
    const view = mountLeft({ left, action: { label: 'See plans', onPress } });
    const notice = screen.getByTestId('multiplayer-games-left');
    expect(notice.textContent).toContain(said);
    expect(notice.getAttribute('data-left')).toBe(String(left));
    screen.getByTestId('multiplayer-find');
    fireEvent.click(screen.getByRole('button', { name: 'See plans' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    view.unmount();
  }
});

test('nothing is counted while plenty are left or an unfinished game waits', () => {
  const plenty = mountLeft(undefined);
  expect(screen.queryByTestId('multiplayer-games-left')).toBeNull();
  plenty.unmount();
  mountLeft({ left: 2 }, true);
  expect(screen.queryByTestId('multiplayer-games-left')).toBeNull();
});
