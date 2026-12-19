import {
  type GameRules,
  gameSides,
  rulesChooseTurn,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type GameSession,
  gameSessionPersonSide,
  gameSessionSharesBoard,
  rotatedGameSessionSide,
} from './game-session-state';

function casualGame(game: GameSession): boolean {
  return (
    game.status === 'active' &&
    game.mode === 'vs-human' &&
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

function previousPosition(game: GameSession, actor: string, rules: TurnGames) {
  if (!casualGame(game) || !localTable(game, actor)) return null;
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
  return previousPosition(game, actor, rules) !== null;
}

export function takeBack(
  game: GameSession,
  actor: string,
  now: number,
  rules: TurnGames
): GameSession | null {
  const previous = previousPosition(game, actor, rules);
  if (!previous) return null;
  return {
    ...game,
    ...previous,
    moves: game.moves.slice(0, -1),
    revision: game.revision + 1,
    turnStartedAt: Math.floor(now),
    drawOfferedBy: '',
    drawAcceptedBy: [],
    declinedOffers: [],
  };
}
