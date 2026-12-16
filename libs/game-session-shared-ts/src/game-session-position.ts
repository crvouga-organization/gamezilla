import {
  type GameBotChoices,
  type GamePositionRules,
  type GameRules,
  gameSides,
  type RecordedMove,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { milestonesToRecordedMoves } from '@pkgs/turn-game-shared-ts/game-simulation';
import type { GameSession } from './game-session-state';

const VERIFIED = new WeakMap<GameRules, Set<string>>();
const VERIFIED_LIMIT = 256;

function retainedKey(game: Pick<GameSession, 'fen' | 'moves'>): string {
  return JSON.stringify([game.fen, game.moves.map((move) => move.uci)]);
}

export function rememberGameSessionPosition(
  game: Pick<GameSession, 'fen' | 'moves'>,
  played: GameRules
): void {
  const known = VERIFIED.get(played) ?? new Set<string>();
  VERIFIED.set(played, known);
  known.add(retainedKey(game));
  if (known.size > VERIFIED_LIMIT) {
    const oldest = known.values().next();
    if (oldest.done !== true) known.delete(oldest.value);
  }
}

import { simulationCommandKey } from './simulation-command-state';

function simulationInitialPosition(
  position: string,
  rules: GamePositionRules
): string {
  return rules.configuration?.restart(position) ?? rules.initial();
}

export function simulationMilestoneMoves(
  game: Pick<GameSession, 'fen' | 'milestones'>,
  rules: TurnGames
): readonly RecordedMove[] {
  const milestones = game.milestones ?? [];
  if (milestones.length === 0) return [];
  const positionRules = rules.forPosition(game.fen);
  return milestonesToRecordedMoves(
    milestones,
    simulationInitialPosition(game.fen, positionRules)
  );
}

function assertSimulationSession(
  game: GameSession,
  positionRules: GamePositionRules,
  rules: TurnGames
): void {
  const simulation = rules.simulation(positionRules.id);
  if (simulation === undefined || simulation.codec.decode(game.fen) === null)
    throw new Error('The retained simulation position is invalid');
  for (const milestone of game.milestones ?? []) {
    if (simulation.codec.decode(milestone.position) === null)
      throw new Error('The retained simulation milestone is invalid');
  }
}

export function assertGameSessionPosition(
  game: GameSession,
  rules: TurnGames
): void {
  const positionRules = rules.forPosition(game.fen);
  const expected = gameSides(positionRules);
  if (JSON.stringify(game.sides) !== JSON.stringify(expected))
    throw new Error('The retained game roster does not match its rules');
  const turns = rules.turnsForPosition(game.fen);
  if (
    turns !== undefined &&
    VERIFIED.get(turns)?.has(retainedKey(game)) === true
  )
    return;
  const actions = game.moves.map((move) => move.uci);
  if (turns === undefined) {
    assertSimulationSession(game, positionRules, rules);
    return;
  }
  const replayed = replaySession(turns, game.fen, actions, actions.length);
  const simulation = rules.simulation(turns.id);
  const matches =
    simulation?.commands === undefined
      ? replayed === game.fen
      : simulationCommandKey(simulation, replayed) ===
        simulationCommandKey(simulation, game.fen);
  if (!matches)
    throw new Error(
      'The retained game position does not match its action history'
    );
  rememberGameSessionPosition(game, turns);
}
function replaySession(
  turns: GameRules,
  position: string,
  actions: readonly string[],
  ply: number
): string {
  if (actions.length === 0 && turns.configuration)
    return turns.configuration.restart(position);
  return turns.replay(actions, ply);
}
function simulationPositionAt(
  game: GameSession,
  ply: number,
  rules: TurnGames
): string | null {
  const milestones = game.milestones ?? [];
  if (!Number.isInteger(ply) || ply < 0 || ply > milestones.length) return null;
  if (milestones.length === 0) return game.fen;
  if (ply === 0)
    return simulationInitialPosition(game.fen, rules.forPosition(game.fen));
  return milestones[ply - 1]?.position ?? null;
}

export function gameSessionPositionAt(
  game: GameSession,
  ply: number,
  rules: TurnGames
): string | null {
  assertGameSessionPosition(game, rules);
  const turns = rules.turnsForPosition(game.fen);
  if (turns === undefined) return simulationPositionAt(game, ply, rules);
  if (!Number.isInteger(ply) || ply < 0 || ply > game.moves.length) return null;
  return replaySession(
    turns,
    game.fen,
    game.moves.map((move) => move.uci),
    ply
  );
}
export function gameSessionBots(
  game: GameSession,
  rules: TurnGames
): GameBotChoices {
  const gameSessions = rules.capability(
    rules.forPosition(game.fen).id,
    'vs-bot'
  );
  if (gameSessions === undefined)
    throw new Error('The game offers no Game Sessions');
  return gameSessions.bots;
}
export function gameSessionBotMove(
  game: GameSession,
  rules: TurnGames,
  turn: { readonly random: () => number; readonly hand: string | null }
): string | null {
  return (
    gameSessionBots(game, rules).choose?.(
      game.fen,
      game.difficulty[game.turn],
      turn.random,
      turn.hand
    ) ?? null
  );
}
export function gameSessionLegalMoves(
  game: GameSession,
  rules: TurnGames
): readonly string[] {
  return game.status === 'active'
    ? (rules.turnsForPosition(game.fen)?.legal(game.fen) ?? [])
    : [];
}
