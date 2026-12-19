import {
  type GameRules,
  gameSides,
  rulesChooseTurn,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { GameSessionChoice } from './game-session-choice';
import {
  type GameSession,
  gameSessionPersonSide,
  gameSessionSharesBoard,
  rotatedGameSessionSide,
} from './game-session-state';

function casualGame(game: GameSession): boolean {
  return (
    game.status === 'active' &&
    game.tournamentRules === undefined &&
    game.minutes === 0 &&
    game.increment === 0 &&
    game.tournamentId === undefined &&
    !game.tournamentClock &&
    !game.tournamentPairing &&
    !game.hadStandIn &&
    game.standIns.length === 0
  );
}

function localTable(game: GameSession, actor: string): boolean {
  const own = gameSessionPersonSide(game, actor);
  return (
    game.mode === 'vs-human' &&
    game.creator === actor &&
    own !== null &&
    gameSessionSharesBoard(game) &&
    game.sides.every((side) => side === own || game[side].kind === 'local') &&
    game.awaiting.length === 0 &&
    game.committed.length === 0
  );
}

function publicTurns(game: GameSession, rules: TurnGames) {
  const turns = rules.turnsForPosition(game.fen);
  if (
    !turns ||
    turns.setup ||
    turns.hands ||
    rules.simulation(turns.id) ||
    !rules.capability(turns.id, 'vs-human')?.localPlayers
  )
    return null;
  const sides = gameSides(turns);
  return sides.length === game.sides.length &&
    sides.every((side, index) => game.sides[index] === side)
    ? turns
    : null;
}

function replayBeforeLast(
  game: GameSession,
  turns: GameRules,
  actions: readonly string[]
) {
  const ply = actions.length - 1;
  if (!rulesChooseTurn(turns, game.fen))
    return {
      fen: turns.replay(actions, ply),
      turn: rotatedGameSessionSide(game, game.turn),
    };
  const kept = actions[ply - 1];
  if (kept === undefined)
    return { fen: turns.replay(actions, 0), turn: 'white' as const };
  const prior = turns.play(
    turns.replay(actions, ply - 1),
    kept,
    '',
    actions.slice(0, ply - 1)
  );
  if (!prior || prior.winner !== null || !game.sides.includes(prior.turn))
    return null;
  return { fen: prior.position, turn: prior.turn };
}

function verifiedPosition(game: GameSession, turns: GameRules) {
  const actions = game.moves.map((move) => move.uci);
  const last = actions.at(-1);
  if (!last) return null;
  const prior = replayBeforeLast(game, turns, actions);
  if (!prior) return null;
  const played = turns.play(prior.fen, last, '', actions.slice(0, -1));
  if (
    !played ||
    played.winner !== null ||
    played.position !== game.fen ||
    played.turn !== game.turn
  )
    return null;
  return prior;
}

function soloBotTable(game: GameSession, actor: string) {
  return (
    game.mode === 'vs-bot' &&
    game.creator === actor &&
    gameSessionPersonSide(game, actor) === game.turn &&
    game.sides.every(
      (side) => side === game.turn || game[side].kind === 'bot'
    ) &&
    game.awaiting.length === 0 &&
    game.committed.length === 0
  );
}

function lastDecision(game: GameSession, actor: string, rules: TurnGames) {
  if (!casualGame(game)) return null;
  const local = localTable(game, actor);
  if (!local && !soloBotTable(game, actor)) return null;
  let cursor = game;
  for (let remaining = game.moves.length; remaining > 0; remaining--) {
    const previous = restore(cursor, rules);
    if (!previous) return null;
    const moves = cursor.moves.slice(0, -1);
    if (local || previous.turn === game.turn) return { ...previous, moves };
    cursor = { ...cursor, ...previous, moves };
  }
  return null;
}

function restore(game: GameSession, rules: TurnGames) {
  try {
    const turns = publicTurns(game, rules);
    return turns && verifiedPosition(game, turns);
  } catch {
    return null;
  }
}

export function canTakeBack(
  game: GameSession,
  actor: string,
  rules: TurnGames
): boolean {
  return lastDecision(game, actor, rules) !== null;
}

export function takeBack(
  game: GameSession,
  actor: string,
  now: number,
  rules: TurnGames
): GameSession | null {
  const previous = lastDecision(game, actor, rules);
  if (!previous) return null;
  return { ...rewind(game, previous, now), declinedOffers: [] };
}

function rewind(
  game: GameSession,
  previous: Pick<GameSession, 'fen' | 'turn' | 'moves'>,
  now: number
): GameSession {
  return {
    ...game,
    ...previous,
    undoApprovals: undefined,
    rewound: true,
    revision: game.revision + 1,
    turnStartedAt: Math.floor(now),
    drawOfferedBy: '',
    drawAcceptedBy: [],
  };
}

function humanTable(game: GameSession, actor: string) {
  return (
    game.mode === 'vs-human' &&
    casualGame(game) &&
    game.moves.length > 0 &&
    game.drawOfferedBy === '' &&
    game.awaiting.length === 0 &&
    game.committed.length === 0 &&
    gameSessionPersonSide(game, actor) !== null &&
    game.sides.every((side) => game[side].kind === 'person') &&
    new Set(game.sides.map((side) => game[side].person)).size ===
      game.sides.length
  );
}

function voteState(game: GameSession, actor: string, rules: TurnGames) {
  const votes = game.undoApprovals;
  if (votes?.length === 0 || !humanTable(game, actor)) return undefined;
  const previous = restore(game, rules);
  if (!previous) return undefined;
  const mover = game[previous.turn].person;
  if (!votes)
    return actor === mover
      ? { previous, action: 'request' as const }
      : undefined;
  if (votes[0] !== mover) return undefined;
  if (actor === mover) return { previous, action: 'withdraw' as const };
  return {
    previous,
    action: votes.includes(actor) ? ('waiting' as const) : ('answer' as const),
  };
}

export function takebackVote(
  game: GameSession,
  actor: string,
  rules: TurnGames
) {
  const state = voteState(game, actor, rules);
  if (!state) return undefined;
  return {
    action: state.action,
    ply: game.moves.length,
    accepted: game.undoApprovals?.length ?? 0,
    total: game.sides.length,
  };
}

type UndoChoice = Extract<
  GameSessionChoice,
  { operation: 'requestUndo' | 'approveUndo' | 'declineUndo' | 'withdrawUndo' }
>;

export function isTakebackVote(
  choice: GameSessionChoice
): choice is UndoChoice {
  return (
    choice.operation === 'requestUndo' ||
    choice.operation === 'approveUndo' ||
    choice.operation === 'declineUndo' ||
    choice.operation === 'withdrawUndo'
  );
}

function approveTakeback(
  game: GameSession,
  actor: string,
  now: number,
  state: NonNullable<ReturnType<typeof voteState>>
) {
  if (state.action !== 'answer' || !game.undoApprovals) return null;
  const undoApprovals = [...game.undoApprovals, actor];
  if (!game.sides.every((side) => undoApprovals.includes(game[side].person)))
    return { ...game, undoApprovals };
  return rewind(
    game,
    { ...state.previous, moves: game.moves.slice(0, -1) },
    now
  );
}

function currentVote(game: GameSession, choice: UndoChoice) {
  return (
    choice.gameId === game.id &&
    choice.ply === game.moves.length &&
    choice.revision === game.revision
  );
}

export function voteTakeback(
  game: GameSession,
  choice: UndoChoice,
  { actor, now }: { actor: string; now: number },
  rules: TurnGames
): GameSession | null {
  if (!currentVote(game, choice)) return null;
  const state = voteState(game, actor, rules);
  if (!state) return null;
  switch (choice.operation) {
    case 'requestUndo':
      return state.action === 'request'
        ? { ...game, undoApprovals: [actor] }
        : null;
    case 'withdrawUndo':
      return state.action === 'withdraw'
        ? { ...game, undoApprovals: [] }
        : null;
    case 'declineUndo':
      return state.action === 'answer' ? { ...game, undoApprovals: [] } : null;
    case 'approveUndo':
      return approveTakeback(game, actor, now, state);
  }
}
