import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type {
  GameSessionChoice,
  GameSessionOperation,
} from './game-session-choice';
import type {
  GameSession,
  GameSessionParticipant,
  GameSessionSide,
} from './game-session-state';
import {
  BOT_GAME_SESSION_SIDE,
  CLOSED_GAME_SESSION_SIDE,
  gameSessionPersonSide,
  gameSessionSharesBoard,
  LOCAL_GAME_SESSION_SIDE,
  newGameSession,
  OPEN_GAME_SESSION_SIDE,
  rotatedGameSessionSide,
} from './game-session-state';

function waiting({ kind }: GameSessionParticipant): boolean {
  return kind === 'open' || kind === 'invitation';
}

function readyAfterSeatChange(
  game: GameSession,
  side: GameSessionSide,
  participant: GameSessionParticipant
): GameSessionSide[] {
  const settingsStillAgreed =
    waiting(game[side]) &&
    (waiting(participant) || participant.kind === 'person');
  return settingsStillAgreed
    ? game.ready.filter((ready) => ready !== side)
    : [];
}

export function replaceGameSessionSide(
  game: GameSession,
  side: GameSessionSide,
  participant: GameSessionParticipant
): GameSession {
  if (
    game[side].kind === participant.kind &&
    game[side].person === participant.person
  )
    return game;
  return {
    ...game,
    [side]: participant,
    ready: readyAfterSeatChange(game, side, participant),
    revision: game.revision + 1,
  };
}

type SeatMove = {
  readonly from: GameSessionSide;
  readonly to: GameSessionSide;
};

function readyAfterExchange(
  game: GameSession,
  { from, to }: SeatMove
): GameSessionSide[] {
  if (!waiting(game[to])) return [];
  return game.sides.filter((side) =>
    side === to
      ? game.ready.includes(from)
      : side !== from && game.ready.includes(side)
  );
}

function exchangeGameSessionSides(
  game: GameSession,
  move: SeatMove,
  person: GameSessionParticipant
): GameSession {
  const { from, to } = move;
  return {
    ...game,
    [from]: game[to],
    [to]: person,
    difficulty: {
      ...game.difficulty,
      [from]: game.difficulty[to],
      [to]: game.difficulty[from],
    },
    ready: readyAfterExchange(game, move),
    revision: game.revision + 1,
  };
}

function setGameSessionClock(
  game: GameSession,
  minutes: number,
  increment: number
): GameSession {
  return game.minutes === minutes && game.increment === increment
    ? game
    : { ...game, minutes, increment, ready: [], revision: game.revision + 1 };
}

function setGameSessionReady(
  game: GameSession,
  actor: string,
  ready: boolean
): GameSession {
  const side = gameSessionPersonSide(game, actor);
  if (side === null) return game;
  const next = ready
    ? game.sides.filter((s) => s === side || game.ready.includes(s))
    : game.ready.filter((s) => s !== side);
  return { ...game, ready: next };
}

const FIXED_SEAT_PARTICIPANTS: Partial<
  Record<GameSessionOperation, GameSessionParticipant>
> = {
  local: LOCAL_GAME_SESSION_SIDE,
  open: OPEN_GAME_SESSION_SIDE,
  revoke: OPEN_GAME_SESSION_SIDE,
  decline: OPEN_GAME_SESSION_SIDE,
  release: OPEN_GAME_SESSION_SIDE,
  close: CLOSED_GAME_SESSION_SIDE,
};

function seatParticipant(
  choice: GameSessionChoice,
  actor: string
): GameSessionParticipant | undefined {
  if (choice.operation === 'invite')
    return { kind: 'invitation', person: choice.person };
  if (
    choice.operation === 'take' ||
    choice.operation === 'accept' ||
    choice.operation === 'claim'
  )
    return { kind: 'person', person: actor };
  return FIXED_SEAT_PARTICIPANTS[choice.operation];
}

function seatGameParticipant(
  game: GameSession,
  choice: Extract<GameSessionChoice, { side: GameSessionSide }>,
  participant: GameSessionParticipant,
  actor: string
): GameSession {
  const to = choice.side;
  const from =
    participant.kind === 'person'
      ? game.sides.find((side) => game[side].person === actor)
      : undefined;
  const seated =
    from === undefined || from === to
      ? replaceGameSessionSide(game, to, participant)
      : exchangeGameSessionSides(game, { from, to }, participant);
  const sitsDown = from === undefined || game[from].kind !== 'person';
  return seated !== game &&
    sitsDown &&
    (choice.operation === 'accept' || choice.operation === 'claim')
    ? setGameSessionReady(seated, actor, true)
    : seated;
}

function configureGameSeat(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): GameSession {
  if (!('side' in choice)) return game;
  const participant = seatParticipant(choice, actor);
  return participant === undefined
    ? game
    : seatGameParticipant(game, choice, participant, actor);
}

function swapGameSessionSides(game: GameSession): GameSession {
  const difficulty = { ...game.difficulty };
  const rotated = {
    ...game,
    difficulty,
    ready: [],
    revision: game.revision + 1,
  };
  for (const side of game.sides) {
    const previous = rotatedGameSessionSide(game, side);
    rotated[side] = game[previous];
    difficulty[side] = game.difficulty[previous];
  }
  return game.sides.every(
    (side) =>
      rotated[side].kind === game[side].kind &&
      rotated[side].person === game[side].person &&
      rotated.difficulty[side] === game.difficulty[side]
  )
    ? game
    : rotated;
}

export function configureGameSession(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
): GameSession {
  switch (choice.operation) {
    case 'difficulty':
      return {
        ...game,
        [choice.side]: BOT_GAME_SESSION_SIDE,
        difficulty: { ...game.difficulty, [choice.side]: choice.difficulty },
        ready: [],
        revision: game.revision + 1,
      };
    case 'ready':
      return setGameSessionReady(game, actor, true);
    case 'unready':
      return setGameSessionReady(game, actor, false);
    case 'swap':
      return swapGameSessionSides(game);
    case 'clock':
      return setGameSessionClock(game, choice.minutes, choice.increment);
    case 'untimed':
      return setGameSessionClock(game, 0, 0);
    default:
      return configureGameSeat(game, choice, actor);
  }
}

function inheritSide(
  participant: GameSessionParticipant,
  members: readonly string[],
  localPlayer: string | null
): GameSessionParticipant {
  if (participant.kind === 'bot' || participant.kind === 'local')
    return participant;
  if (participant.kind !== 'person') return OPEN_GAME_SESSION_SIDE;
  const person = localPlayer ?? participant.person;
  return members.includes(person)
    ? { kind: 'person', person }
    : OPEN_GAME_SESSION_SIDE;
}

export function rematchPosition(game: GameSession, rules: TurnGames): string {
  const position = rules.forPosition(game.fen);
  return position.configuration?.restart(game.fen) ?? position.initial();
}

export function rematchGameSession(
  game: GameSession,
  { id, creator }: Pick<GameSession, 'id' | 'creator'>,
  members: readonly string[],
  rules: TurnGames
): GameSession {
  const next = newGameSession({
    id,
    creator,
    position: rematchPosition(game, rules),
    sides: game.sides,
    mode: game.mode,
  });
  const localPlayer =
    game.mode === 'vs-bot' || gameSessionSharesBoard(game) ? creator : null;
  for (const side of game.sides) {
    const previous = rotatedGameSessionSide(game, side);
    next[side] = inheritSide(game[previous], members, localPlayer);
    next.difficulty[side] = game.difficulty[previous];
  }
  return { ...next, minutes: game.minutes, increment: game.increment };
}
