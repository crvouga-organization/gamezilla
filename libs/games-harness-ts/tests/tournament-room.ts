import { expect } from 'bun:test';
import { scriptedRandom } from '@libs/game-session-harness-ts/played-rules';
import {
  competitiveGame,
  tournamentResults,
} from '@libs/game-session-shared-ts/competition-results';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { selectRoomSimulation } from '@libs/game-session-shared-ts/simulation-room-selection';
import {
  ChangeTournament,
  type Tournament,
  TournamentsAttr,
} from '@libs/game-session-shared-ts/space-tournament';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import type { Message } from '@pkgs/message-shared-ts/message';
import {
  assertRoomModuleName,
  type RoomState,
} from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

const games = HARNESS_GAMES.map((game) => game.shared);
export const tournamentRules = createTurnGames(
  games.map((game) => game.registration)
);
export const identify = (fen: string) => competitiveGame(tournamentRules, fen);

function tournamentEntry(state: RoomState) {
  return present(TournamentsAttr.from(state)[0], 'tournament');
}

function standings(state: RoomState) {
  return tournamentResults(
    tournamentEntry(state),
    GameSessionsAttr.from(state),
    identify
  );
}

function tournamentActions(
  state: () => RoomState,
  send: (actor: string, payload: Message, accepted: boolean) => void
) {
  const sessions = () => GameSessionsAttr.from(state());
  const current = () => present(sessions().current, 'game');
  const entry = () => tournamentEntry(state());
  function play(actor: string, input: GameSessionInput, accepted = true) {
    const game = sessions().current;
    send(
      actor,
      ChangeGameSession({
        ...input,
        gameId: game?.id ?? null,
        revision: game?.revision ?? 0,
      }),
      accepted
    );
  }
  function pair(players: string[], accepted = true) {
    send(
      'alice',
      ChangeTournament({
        operation: 'pair',
        id: entry().id,
        players,
        previous: sessions().current?.id ?? null,
      }),
      accepted
    );
  }
  return { sessions, current, entry, play, pair };
}

export function tournamentRoom(members: readonly string[]) {
  let ts = 0;
  let random = scriptedRandom([]);
  const room = createSpaceModule(assertRoomModuleName('tournament'), games, {
    now: () => ts,
    random: () => random(),
    authority: true,
  });
  const initial = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(members.map((p) => [p, { joinedAt: '2026-01-01' }]))
    ),
  };
  let state = initial;
  const events: Message[] = [];
  function send(actor: string, payload: Message, accepted = true) {
    const id = `command-${++ts}`;
    const result = room.decide(state, { id, ts, payload }, actor);
    if (!result.ok && accepted) throw new Error(JSON.stringify(result.error));
    expect(result.ok).toBe(accepted);
    if (result.ok) {
      events.push(...result.events);
      state = result.events.reduce(room.reduce, state);
    }
    return ts;
  }
  return {
    send,
    ...tournamentActions(() => state, send),
    nextCommandAt(time: number) {
      ts = time - 1;
    },
    deal(draws: readonly number[]) {
      random = scriptedRandom(draws);
    },
    setTournament(cup: Tournament) {
      state = { ...state, ...TournamentsAttr([cup]) };
    },
    scores: () => standings(state),
    replay: () =>
      standings(structuredClone(events).reduce(room.reduce, initial)),
    simulation: () =>
      present(selectRoomSimulation(state, tournamentRules, null), 'simulation'),
  };
}
