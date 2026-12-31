import { assert } from '@platform/assert-shared/singleton';
import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { Message } from '@platform/message-shared/message';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import { acceptsGameStarts } from '@platform/turn-game-shared/game-capabilities';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import type { GameCommandContext } from '@product/spaces-shared/game';
import {
  SpaceMembersRoomAttr,
  spaceMembersRestricted,
  spaceSeatMemberIds,
} from '@product/spaces-shared/space-members-messages';
import * as z from 'zod';
import type { GameSessionChoice } from './game-session-choice';
import { gameSessionEvtNs } from './game-session-commands';
import { rematchGameSession } from './game-session-configuration';
import { changedGameSessions, refuseGameSession } from './game-session-result';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  gameSessionPersonSide,
  gameSessionTerminal,
} from './game-session-state';

const rematchSchema = z
  .object({
    gameId: z.string(),
    agreed: z.array(z.string().min(1)).max(4),
    declinedBy: z.string(),
  })
  .strict()
  .refine((rematch) => rematch.agreed.length === 0 || !rematch.declinedBy);
export type GameSessionRematch = z.infer<typeof rematchSchema>;

const NO_REMATCH: GameSessionRematch = {
  gameId: '',
  agreed: [],
  declinedBy: '',
};

function readRematch(value: unknown): GameSessionRematch {
  const parsed = rematchSchema.safeParse(value);
  return parsed.success ? parsed.data : NO_REMATCH;
}

export const GameSessionRematchAttr = createAttrNamespace(
  GAME_PLATFORM_NAMESPACE,
  'custom'
).json('rematch', readRematch);

export const GameSessionRematchChanged = gameSessionEvtNs(
  'rematch-changed',
  (p): p is GameSessionRematch => rematchSchema.safeParse(p).success
);

export function gameSessionRematch(
  state: RoomState,
  game: Pick<GameSession, 'id'>
): GameSessionRematch {
  const rematch = GameSessionRematchAttr.from(state);
  return rematch.gameId === game.id
    ? rematch
    : { ...NO_REMATCH, gameId: game.id };
}

export function keptGameSessionRematch(
  state: RoomState,
  current: GameSession | null
): RoomState {
  const { gameId } = GameSessionRematchAttr.from(state);
  if (gameId === '' || gameId === current?.id) return state;
  return { ...state, ...GameSessionRematchAttr(NO_REMATCH) };
}

function gameSessionRematchPeople(game: GameSession): readonly string[] {
  return [
    ...new Set(
      game.sides.flatMap((side) =>
        game[side].kind === 'person' ? [game[side].person] : []
      )
    ),
  ];
}

function playedTable(game: GameSession): boolean {
  return (
    game.startedAt !== null &&
    gameSessionRematchPeople(game).length > 0 &&
    game.sides.every((side) =>
      ['person', 'bot', 'local'].includes(game[side].kind)
    )
  );
}

function missingPerson(state: RoomState, game: GameSession): string | null {
  const members = spaceSeatMemberIds(state);
  return (
    gameSessionRematchPeople(game).find(
      (person) => !members.includes(person)
    ) ?? null
  );
}

function kept(people: readonly string[], state: RoomState): boolean {
  return !people.some((person, index) =>
    people
      .slice(index + 1)
      .some((other) => spaceMembersRestricted(state, person, other))
  );
}

function gameSessionRematchStarts(
  state: RoomState,
  game: GameSession,
  person: string
): boolean {
  return (
    playedTable(game) &&
    gameSessionPersonSide(game, person) !== null &&
    missingPerson(state, game) === null
  );
}

function gameSessionRematchAgreed(
  state: RoomState,
  game: GameSession,
  person: string
): readonly string[] {
  assert.nonEmptyString(person, 'a rematch agreement needs a person');
  const { agreed } = gameSessionRematch(state, game);
  return [...new Set([...agreed, person])];
}

function askRefusal(
  state: RoomState,
  game: GameSession,
  person: string
): string {
  const setsUp = SpaceMembersRoomAttr.hostMemberId.from(state) === person;
  if (gameSessionPersonSide(game, person) === null)
    return setsUp ? '' : 'not a participant';
  if (!gameSessionRematchStarts(state, game, person)) {
    if (setsUp) return '';
    return missingPerson(state, game) === null
      ? 'only the host creates a Game Session'
      : 'a player left the space';
  }
  if (!kept(gameSessionRematchPeople(game), state))
    return 'rematch unavailable';
  const { declinedBy } = gameSessionRematch(state, game);
  return declinedBy === '' || declinedBy === person ? '' : 'rematch declined';
}

export function gameSessionRematchRefusal(
  state: RoomState,
  game: GameSession,
  choice: GameSessionChoice,
  person: string
): string {
  if (choice.operation === 'rematch') return askRefusal(state, game, person);
  if (choice.operation !== 'declineRematch') return '';
  return gameSessionPersonSide(game, person) === null
    ? 'not a participant'
    : '';
}

export type GameSessionRematchStanding = {
  readonly state: 'none' | 'offer' | 'offered' | 'answer' | 'declined' | 'left';
  readonly by: string;
  readonly agreed: number;
  readonly total: number;
};

const NO_STANDING: GameSessionRematchStanding = {
  state: 'none',
  by: '',
  agreed: 0,
  total: 0,
};

function answerStanding(
  { agreed, declinedBy }: GameSessionRematch,
  person: string
): Pick<GameSessionRematchStanding, 'state' | 'by'> {
  if (declinedBy !== '' && declinedBy !== person)
    return { state: 'declined', by: declinedBy };
  const asker = agreed[0] ?? '';
  if (asker === '') return { state: 'offer', by: '' };
  return { state: agreed.includes(person) ? 'offered' : 'answer', by: asker };
}

export function gameSessionRematchStanding(
  state: RoomState,
  game: GameSession | null,
  person: string
): GameSessionRematchStanding {
  if (
    game === null ||
    !gameSessionTerminal(game) ||
    !playedTable(game) ||
    gameSessionPersonSide(game, person) === null
  )
    return NO_STANDING;
  const rematch = gameSessionRematch(state, game);
  const counted = {
    agreed: rematch.agreed.length,
    total: gameSessionRematchPeople(game).length,
  };
  const missing = missingPerson(state, game);
  return missing === null
    ? { ...counted, ...answerStanding(rematch, person) }
    : { ...counted, state: 'left', by: missing };
}

export function withoutAbsentAgreements(state: RoomState): Message | null {
  const game = GameSessionsAttr.from(state).current;
  if (game === null) return null;
  const rematch = gameSessionRematch(state, game);
  const members = spaceSeatMemberIds(state);
  const away = SpaceMembersRoomAttr.away.from(state);
  const agreed = rematch.agreed.filter(
    (person) => members.includes(person) && !Object.hasOwn(away, person)
  );
  return agreed.length === rematch.agreed.length
    ? null
    : GameSessionRematchChanged({ ...rematch, agreed });
}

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
  const prior = rules.forPosition(game.fen);
  if (!rules.offers(prior.id, game.mode) || !acceptsGameStarts(prior))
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
