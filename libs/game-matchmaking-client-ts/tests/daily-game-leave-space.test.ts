import { expect, mock, test } from 'bun:test';
import {
  type MatchNavigationInput,
  matchNavigationState,
} from '@libs/game-matchmaking-client-ts/multiplayer-screen';
import { matchedGameToRestore } from '@libs/game-matchmaking-client-ts/return-to-game-offer';
import type { UnfinishedGame } from '@libs/game-matchmaking-client-ts/use-unfinished-game';

function navigationInput(
  over: Partial<MatchNavigationInput> = {}
): MatchNavigationInput {
  return {
    game: { id: 'g-1', outcome: 'ongoing', time_control: 'chess/3d' },
    stored: null,
    participant: true,
    searching: false,
    playing: true,
    leaveAction: 'resign',
    manyPlayers: false,
    stop: mock(() => undefined),
    onBackFromBoard: mock(() => undefined),
    submitLeave: mock(async () => true),
    ...over,
  };
}

// regression: daily-game-locked-space-navigation
test('an ongoing daily matched game lets the player leave the board without resigning and does not auto-restore the space', () => {
  const onBackFromBoard = mock(() => undefined);
  const dailyNav = matchNavigationState(
    navigationInput({ onBackFromBoard })
  );
  expect(dailyNav.phase).toBe('watching');
  if (dailyNav.phase === 'watching') {
    dailyNav.leave();
  }
  expect(onBackFromBoard).toHaveBeenCalledWith(false);

  expect(
    matchNavigationState(navigationInput({ playing: false })).phase
  ).toBe('setup');
  expect(
    matchNavigationState(
      navigationInput({
        game: null,
        stored: { outcome: 'ongoing', time_control: 'chess/3d' },
      })
    ).phase
  ).toBe('watching');

  const liveNav = matchNavigationState(
    navigationInput({
      game: { id: 'g-2', outcome: 'ongoing', time_control: 'chess/5+0' },
    })
  );
  expect(liveNav.phase).toBe('playing');
  expect(
    matchNavigationState(
      navigationInput({
        game: { id: 'g-2', outcome: 'ongoing', time_control: 'chess/5+0' },
        playing: false,
      })
    ).phase
  ).toBe('locked');

  const dailyWaiting: UnfinishedGame = {
    kind: 'matched',
    gameId: 'chess',
    href: '/games/chess',
    daily: {
      game: 'Chess',
      myTurn: false,
      playerId: 'bob',
      lastMove: 'e4',
      figures: null,
    },
  };
  const liveWaiting: UnfinishedGame = {
    kind: 'matched',
    gameId: 'chess',
    href: '/games/chess',
    daily: null,
  };
  const baseRestore = {
    hosting: true,
    readOnly: false,
    canShow: true,
    online: true,
    onBoard: false,
  };
  expect(matchedGameToRestore({ ...baseRestore, waiting: dailyWaiting })).toBe(
    null
  );
  expect(matchedGameToRestore({ ...baseRestore, waiting: liveWaiting })).toBe(
    'chess'
  );
});
