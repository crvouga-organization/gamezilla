import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { GameSessionChoice } from './game-session-choice';
import { rematchGameSession } from './game-session-configuration';
import {
  GameSessionRematchChanged,
  gameSessionRematchAgreed,
  gameSessionRematchPeople,
  gameSessionRematchStarts,
} from './game-session-rematch';
import { changedGameSessions, refuseGameSession } from './game-session-result';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
} from './game-session-state';

type RematchContext = {
  readonly games: GameSessions;
  readonly members: readonly string[];
  readonly rules: TurnGames;
  readonly play: (
    state: RoomState,
    start: GameSessionChoice,
    games: GameSessions
  ) => HandleResult;
};

function rematchCreator(
  state: RoomState,
  game: GameSession,
  actor: string,
  members: readonly string[]
): string {
  if (gameSessionRematchPeople(game).length === 1) return actor;
  const host = SpaceMembersRoomAttr.hostMemberId.from(state);
  return (
    [host, game.creator].find(
      (person) => person !== null && members.includes(person)
    ) ?? actor
  );
}

function startedRematch(
  state: RoomState,
  ctx: GameCommandContext,
  game: GameSession,
  { games, members, rules, play }: RematchContext
): HandleResult {
  if (!rules.offers(rules.forPosition(game.fen).id, game.mode))
    return refuseGameSession('the game offers no Game Sessions');
  const created = rematchGameSession(
    game,
    {
      id: ctx.commandId,
      creator: rematchCreator(state, game, ctx.identity, members),
    },
    members,
    rules
  );
  const current: GameSession = {
    ...created,
    ready: created.sides.filter((side) => created[side].kind === 'person'),
  };
  const next = { current, history: [...games.history, game] };
  return play(
    { ...state, ...GameSessionsAttr(next) },
    { operation: 'start', gameId: current.id, revision: current.revision },
    next
  );
}

export function rematchChoice(
  state: RoomState,
  ctx: GameCommandContext,
  choice: GameSessionChoice,
  context: RematchContext
): HandleResult | null {
  const { games, rules } = context;
  const game = games.current;
  if (game === null) return null;
  const answered = (agreed: readonly string[], declinedBy: string) =>
    changedGameSessions(games, ctx, rules, {
      privately: [
        GameSessionRematchChanged({
          gameId: game.id,
          agreed: [...agreed],
          declinedBy,
        }),
      ],
    });
  if (choice.operation === 'declineRematch') return answered([], ctx.identity);
  if (
    choice.operation !== 'rematch' ||
    !gameSessionRematchStarts(state, game, ctx.identity)
  )
    return null;
  const agreed = gameSessionRematchAgreed(state, game, ctx.identity);
  return gameSessionRematchPeople(game).every((each) => agreed.includes(each))
    ? startedRematch(state, ctx, game, context)
    : answered(agreed, '');
}
