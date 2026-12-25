import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import {
  ChangeGameSession,
  ChangeLocalGameSession,
} from '@libs/game-session-shared-ts/game-session-commands';
import { localGameSessionChoiceAllowed } from '@libs/game-session-shared-ts/game-session-local';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { SPACE_GAME, SPACE_GAME_STEP, spaceGame } from './space-game';
import { HOST } from './space-people';

const TURN_GAMES = createTurnGames([spaceGame.registration]);

const CREATE: GameSessionInput = {
  operation: 'create',
  mode: 'vs-human',
  game: SPACE_GAME,
};

export const TIMED_SOLO_GAME: readonly GameSessionInput[] = [
  CREATE,
  { operation: 'local', side: 'black' },
  { operation: 'clock', minutes: 1, increment: 0 },
  { operation: 'ready' },
  { operation: 'start' },
];

export function gameIn(state: RoomState): GameSession | null {
  return GameSessionsAttr.from(state).current;
}

function preparations(person: string): readonly GameSessionInput[] {
  if (person !== HOST)
    return [{ operation: 'take', side: 'black' }, { operation: 'ready' }];
  return [
    { operation: 'open', side: 'black' },
    { operation: 'local', side: 'black' },
    { operation: 'clock', minutes: 1, increment: 0 },
    { operation: 'ready' },
    { operation: 'start' },
    { operation: 'cancel' },
  ];
}

export function nextGameChoices(
  state: RoomState,
  person: string
): readonly GameSessionInput[] {
  const game = gameIn(state);
  if (game?.status === 'configuring') return preparations(person);
  if (game?.status === 'active')
    return [
      { operation: 'move', uci: SPACE_GAME_STEP, ply: game.moves.length },
      { operation: 'resign' },
    ];
  return person === HOST ? [CREATE] : [];
}

export function gameCommand(
  state: RoomState,
  person: string,
  input: GameSessionInput,
  at: number
): Message {
  const game = gameIn(state);
  const choice = {
    ...input,
    gameId: game?.id ?? null,
    revision: game?.revision ?? 0,
  };
  return person === HOST &&
    localGameSessionChoiceAllowed(game, choice, TURN_GAMES)
    ? ChangeLocalGameSession({ choice, at: Math.floor(at) })
    : ChangeGameSession(choice);
}
