import { expect, spyOn, test } from 'bun:test';
import * as user from '@libs/auth-client-ts/use-current-user';
import { useTournamentRecords } from '@libs/game-session-client-ts/use-game-records';
import { GameSessionHandsAttr } from '@libs/game-session-shared-ts/game-session-hands';
import { GameSessionSetupsAttr } from '@libs/game-session-shared-ts/game-session-setup';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import * as room from '@libs/spaces-client-ts/use-space-room-selector';
import * as turn from '@pkgs/turn-game-client-ts/turn-games-context';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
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
  const account = spyOn(user, 'useMyId').mockImplementation(() => owner);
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
    const record = () => model.spaceRecord(game);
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
