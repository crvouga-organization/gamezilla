import { expect, mock, test } from 'bun:test';
import {
  type MatchNavigationInput,
  matchNavigationState,
} from '@libs/game-matchmaking-client-ts/match-navigation-state';
import { matchedGameToRestore } from '@libs/game-matchmaking-client-ts/return-to-game-offer';
import type { UnfinishedGame } from '@libs/game-matchmaking-client-ts/use-unfinished-game';

function navigationInput(
  over: Partial<MatchNavigationInput> = {}
): MatchNavigationInput {
  return {
    game: { id: 'g-1', outcome: 'ongoing', time_control: 'fixture-game/3d' },
    stored: null,
    participant: true,
    searching: false,
    playing: true,
    online: true,
    leaveAction: 'resign',
    manyPlayers: false,
    stop: mock(async () => undefined),
    onBackFromBoard: mock(() => undefined),
    submitLeave: mock(async () => true),
    ...over,
  };
}

// regression: daily-game-locked-space-navigation
test('an ongoing daily matched game lets the player leave the board without resigning while live games stay guarded', () => {
  const onBackFromBoard = mock(() => undefined);
  const dailyNav = matchNavigationState(navigationInput({ onBackFromBoard }));
  expect(dailyNav.phase).toBe('watching');
  if (dailyNav.phase === 'watching') {
    dailyNav.leave();
  }
  expect(onBackFromBoard).toHaveBeenCalledWith(false);
  expect(matchNavigationState(navigationInput({ playing: false })).phase).toBe(
    'setup'
  );
  expect(
    matchNavigationState(
      navigationInput({
        game: null,
        stored: { outcome: 'ongoing', time_control: 'fixture-game/3d' },
      })
    ).phase
  ).toBe('watching');

  const liveGame = {
    id: 'g-2',
    outcome: 'ongoing',
    time_control: 'fixture-game/5+0',
  } as const;
  expect(matchNavigationState(navigationInput({ game: liveGame })).phase).toBe(
    'playing'
  );
  expect(
    matchNavigationState(navigationInput({ game: liveGame, playing: false }))
      .phase
  ).toBe('locked');
});

test('space restoration only restores a live matched game on its own game, never daily games or another game', () => {
  const dailyWaiting: UnfinishedGame = {
    kind: 'matched',
    gameId: 'fixture-game',
    href: '/games/fixture-game',
    daily: {
      game: 'Fixture Game',
      myTurn: false,
      playerId: 'bob',
      lastMove: 'e4',
      figures: null,
    },
  };
  const liveWaiting: UnfinishedGame = {
    kind: 'matched',
    gameId: 'fixture-game',
    href: '/games/fixture-game',
    daily: null,
  };
  const base = {
    hosting: true,
    readOnly: false,
    canShow: true,
    online: true,
    sameGame: true,
    onBoard: false,
  };
  expect(matchedGameToRestore({ ...base, waiting: dailyWaiting })).toBe(null);
  expect(matchedGameToRestore({ ...base, waiting: liveWaiting })).toBe(
    'fixture-game'
  );
  expect(
    matchedGameToRestore({ ...base, sameGame: false, waiting: liveWaiting })
  ).toBe(null);
});

test('offline Back cannot abandon a search or live game, but still leaves a daily board', () => {
  const daily = navigationInput({ online: false });
  const live = {
    ...daily,
    game: { id: 'live', outcome: 'ongoing', time_control: 'fixture-game/5+0' },
  } as const;
  const waiting = { ...daily, searching: true, game: null };
  expect(matchNavigationState(daily).phase).toBe('watching');
  expect(matchNavigationState(live).phase).toBe('locked');
  expect(matchNavigationState(waiting).phase).toBe('locked');
  expect(matchNavigationState({ ...live, online: true }).phase).toBe('playing');
  expect(matchNavigationState({ ...waiting, online: true }).phase).toBe(
    'searching'
  );
});
