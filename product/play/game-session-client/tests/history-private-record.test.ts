import { expect, spyOn, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import * as user from '@product/auth-client/use-current-user';
import { useTournamentRecords } from '@product/game-session-client/use-game-records';
import { GameSessionHandsAttr } from '@product/game-session-shared/game-session-hands';
import { GameSessionSetupsAttr } from '@product/game-session-shared/game-session-setup';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import * as room from '@product/spaces-client/use-space-room-selector';
import * as turn from '@product/turn-game-client/turn-games-context';
import { createRoot, createSignal, flush } from 'solid-js';
import { raceGame } from './reference-race-game';

test('space replays show only the current player’s hand and setup', () => {
  const { rules } = raceGame.registration;
  const game: GameSession = {
    ...newGameSession({ id: 'g', position: rules.initial(), creator: 'alice' }),
    black: { kind: 'person', person: 'bob' },
    status: 'completed',
  };
  const state = {
    ...GameSessionSetupsAttr({ g: { white: 'A', black: 'B' } }),
    ...GameSessionHandsAttr({
      g: {
        hands: { white: 'a', black: 'b' },
      },
    }),
  };
  const [owner, change] = createSignal('alice');
  const account = spyOn(user, 'useMyId').mockReturnValue(owner);
  const games = spyOn(turn, 'useTurnGames').mockReturnValue(
    createTurnGames([raceGame.registration])
  );
  const selector = spyOn(room, 'useSpaceRoomSelector').mockImplementation(
    (read) => () => read(state)
  );
  const { model, dispose } = createRoot((dispose) => ({
    model: useTournamentRecords(() => rules.id),
    dispose,
  }));
  try {
    const record = () =>
      model.spaceRecord({ game, actions: [], moves: [], turnTimes: undefined });
    expect(record()).toMatchObject({ setup: 'A', hand: 'a' });
    change('bob');
    flush();
    expect(record()).toMatchObject({ setup: 'B', hand: 'b' });
    change('watcher');
    flush();
    expect(record()).toMatchObject({ setup: null, hand: null });
  } finally {
    dispose();
    selector.mockRestore();
    games.mockRestore();
    account.mockRestore();
  }
});
