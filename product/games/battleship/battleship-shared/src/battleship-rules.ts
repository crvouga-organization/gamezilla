import type {
  GameRules,
  GameSetups,
  PlayedPosition,
  PrivateSetupRules,
  ResolveSetupOptions,
} from '@platform/turn-game-shared/game-rules';
import { boardFor } from './battleship-board';
import {
  acceptFleet,
  type Fleet,
  parseFleet,
  randomFleet,
  shipAt,
} from './battleship-fleet';
import {
  advanceBattleshipPosition,
  availablePowers,
  availableRound,
  type BattleshipPosition,
  encodeBattleshipPosition,
  readBattleshipPosition,
  type Shot,
  untargetedCells,
} from './battleship-position';
import { resolveDropOutcome, revealOnVictory } from './battleship-reveal';
import {
  actionMode,
  type BattleMode,
  changeMode,
  hasPowers,
  isSalvo,
  keepsTurn,
  type POWERS,
  parseProposal,
  type Round,
  roundCells,
  roundProposal,
} from './battleship-rounds';
import { hasDrops, salvoProposal, salvoShotCount } from './battleship-salvo';
import { isNoTouch, radarContacts } from './battleship-spacing';
import { blockedTargetCells, clearedHaloForShots } from './position-helpers';
import {
  BATTLESHIP_REASON,
  otherSide,
  parseRound,
  roundLabel,
  shotAction,
} from './shot-codec';

const BATTLESHIP_ID = 'battleship';

function proposedCells(
  battle: BattleshipPosition,
  proposal: string
): {
  readonly round: 'single' | 'salvo' | (typeof POWERS)[number];
  readonly cells: readonly string[];
} | null {
  const request = parseProposal(proposal);
  if (!request || battle.winner !== null) return null;
  if (!availableRound(battle, request.round)) return null;
  const blocked = blockedTargetCells(battle.shots[battle.turn], battle.mode);
  if (request.round === 'salvo') {
    const needed = salvoShotCount(battle, untargetedCells(battle).length);
    if (
      request.cells.length !== needed ||
      request.cells.some(
        (cell) => blocked.has(cell) || !boardFor(battle.mode).contains(cell)
      )
    )
      return null;
    return { round: 'salvo', cells: request.cells };
  }
  const cells = roundCells(request.round, request.cell, blocked, battle.mode);
  return cells.length > 0 ? { round: request.round, cells } : null;
}

export function canProposeBattleshipShot(
  position: string,
  proposal: string
): boolean {
  const battle = readBattleshipPosition(position);
  return battle !== null && proposedCells(battle, proposal) !== null;
}

function publishesWrecks(mode: NonNullable<BattleshipPosition['mode']>) {
  return (
    mode === 'classic' ||
    isSalvo(mode) ||
    isNoTouch(mode) ||
    hasDrops(mode) ||
    mode.includes('!')
  );
}

function resolveDropSuffix(args: {
  readonly battle: BattleshipPosition;
  readonly mode: BattleMode;
  readonly round: Round;
  readonly shotBody: string;
  readonly fleet: Fleet;
  readonly seed: string;
  readonly random?: () => number;
}): string {
  const { battle, mode, round, shotBody, fleet, seed, random } = args;
  if (!hasDrops(mode)) return '';
  const parsed = parseRound(`${mode}/${round}/${shotBody}`);
  if (!parsed) return '';
  const priorHits = battle.shots[battle.turn].filter(
    (shot) => shot.outcome !== 'miss'
  ).length;
  const newHits = parsed.shots.filter((shot) => shot.outcome !== 'miss').length;
  return resolveDropOutcome({
    battle,
    mode,
    round,
    shots: parsed.shots,
    hit: newHits > 0,
    won: priorHits + newHits === fleet.reduce((n, ship) => n + ship.length, 0),
    seed,
    ...(random === undefined ? {} : { random }),
  });
}

function unpackResolveOptions(options?: ResolveSetupOptions) {
  return {
    review: typeof options === 'string' ? options : options?.review,
    random: typeof options === 'object' ? options.random : undefined,
  };
}

export function resolveBattleshipShot(
  position: string,
  proposal: string,
  setups: GameSetups,
  options?: ResolveSetupOptions
): string | null {
  const battle = readBattleshipPosition(position);
  const planned = battle ? proposedCells(battle, proposal) : null;
  if (!battle || !planned) return null;
  const mode = battle.mode ?? 'classic';
  const fleet = parseFleet(setups[otherSide(battle.turn)], boardFor(mode));
  if (!fleet) return null;
  const { review, random } = unpackResolveOptions(options);
  const revealSunkCells = publishesWrecks(mode);
  const outcomes = roundOutcomes(
    fleet,
    planned.cells,
    battle.shots[battle.turn],
    revealSunkCells
  );
  const shotBody =
    planned.round === 'radar'
      ? outcomes + '@' + radarContacts(fleet, proposal.slice('radar/'.length))
      : outcomes;
  const body =
    shotBody +
    resolveDropSuffix({
      battle,
      mode,
      round: planned.round,
      shotBody,
      fleet,
      seed: `${position}|${proposal}`,
      ...(random === undefined ? {} : { random }),
    });
  const action = mode === 'classic' ? body : `${mode}/${planned.round}/${body}`;
  return review ? resolveReview(action, battle, setups) : action;
}
function resolveReview(
  action: string,
  battle: BattleshipPosition,
  setups: GameSetups
) {
  if (!action.includes(':sunk:')) return action;
  const mode = battle.mode ?? 'classic';
  const next = readBattleshipPosition(
    encodeBattleshipPosition([...battle.actions, action], mode)
  );
  return next ? revealOnVictory(action, next, setups) : null;
}
function roundOutcomes(
  fleet: Fleet,
  cells: readonly string[],
  prior: readonly Shot[],
  revealSunkCells: boolean
): string {
  const first = cells[0];
  if (cells.length === 1 && first && !shipAt(fleet, first))
    return shotAction({ cell: first, outcome: 'miss' });
  const hits = new Set(
    prior.filter((s) => s.outcome !== 'miss').map((s) => s.cell)
  );
  const results: string[] = [];
  for (const at of cells) {
    const ship = shipAt(fleet, at);
    if (ship) hits.add(at);
    const shot: Shot = !ship
      ? { cell: at, outcome: 'miss' }
      : ship.cells.every((c) => hits.has(c))
        ? {
            cell: at,
            outcome: 'sunk',
            ship: ship.ship,
            ...(revealSunkCells ? { cells: ship.cells } : {}),
          }
        : { cell: at, outcome: 'hit' };
    results.push(shotAction(shot));
    if (hits.size === fleet.reduce((n, ship) => n + ship.length, 0)) break;
  }
  return results.join('+');
}
function singleRejection(
  board: BattleshipPosition,
  cell: string,
  prior: ReadonlySet<string>,
  cleared: ReadonlySet<string>
): string | undefined {
  if (prior.has(cell)) return 'already chosen: ' + cell.toUpperCase();
  if (cleared.has(cell)) return 'already cleared: ' + cell.toUpperCase();
  const needed = salvoShotCount(board, untargetedCells(board).length);
  if (isSalvo(board.mode) && needed > 1)
    return `choose ${needed} cells for your salvo`;
  return undefined;
}

function salvoRejection(
  board: BattleshipPosition,
  cells: readonly string[],
  prior: ReadonlySet<string>,
  cleared: ReadonlySet<string>
): string | undefined {
  const repeated = cells.find((cell) => prior.has(cell));
  if (repeated !== undefined)
    return 'already chosen: ' + repeated.toUpperCase();
  const inHalo = cells.find((cell) => cleared.has(cell));
  if (inHalo !== undefined) return 'already cleared: ' + inHalo.toUpperCase();
  const needed = salvoShotCount(board, untargetedCells(board).length);
  if (cells.length !== needed) return `choose ${needed} cells for your salvo`;
  return undefined;
}

export const battleshipSetupRules: PrivateSetupRules = {
  accept: acceptFleet,
  random: randomFleet,
  canPropose: canProposeBattleshipShot,
  resolve: resolveBattleshipShot,
  rejection(position, proposal) {
    const board = readBattleshipPosition(position);
    const choice = parseProposal(proposal);
    if (!board || !choice) return undefined;
    const shots = board.shots[board.turn];
    const prior = new Set(shots.map((entry) => entry.cell));
    const cleared = clearedHaloForShots(shots, board.mode);
    if (choice.round === 'single')
      return singleRejection(board, choice.cell, prior, cleared);
    if (choice.round === 'salvo')
      return salvoRejection(board, choice.cells, prior, cleared);
    return undefined;
  },
};
function played(
  next: BattleshipPosition,
  action: string,
  position: string,
  history: string
): PlayedPosition {
  return {
    position,
    history,
    turn: next.turn,
    label: roundLabel(action),
    winner: next.winner,
    reason: next.winner === null ? null : BATTLESHIP_REASON,
  };
}
function requirePosition(position: string): BattleshipPosition {
  const battle = readBattleshipPosition(position);
  if (battle === null) throw new Error('Invalid Battleship position');
  return battle;
}
export const battleshipRules: GameRules = {
  id: BATTLESHIP_ID,
  setup: battleshipSetupRules,
  recognizes: (position) => readBattleshipPosition(position) !== null,
  initial: () => encodeBattleshipPosition([]),
  configuration: {
    apply(position, choice) {
      const battle = readBattleshipPosition(position);
      if (!battle || battle.actions.length) return null;
      const mode = changeMode(battle.mode ?? 'classic', choice);
      return mode ? encodeBattleshipPosition([], mode) : null;
    },
    restart(position) {
      return encodeBattleshipPosition([], requirePosition(position).mode);
    },
  },
  turnOrder: (position) =>
    keepsTurn(requirePosition(position).mode) ? 'rules' : 'rotation',
  play(position, action) {
    const battle = readBattleshipPosition(position);
    if (!battle || battle.winner || !parseRound(action)) return null;
    const nextPosition = position + (battle.actions.length ? ',' : '') + action;
    const next = advanceBattleshipPosition(battle, action, nextPosition);
    return next
      ? played(
          next,
          action,
          nextPosition,
          nextPosition.slice(encodeBattleshipPosition([], battle.mode).length)
        )
      : null;
  },
  replay(actions, ply) {
    if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
      throw new Error('Invalid Battleship replay position');
    const mode = actionMode(actions[0] ?? '');
    const taken = actions.slice(0, ply);
    const position = encodeBattleshipPosition(taken, mode);
    if (
      taken.some((action) => !action || action.includes(',')) ||
      readBattleshipPosition(position) === null
    )
      throw new Error('Invalid Battleship action history');
    return position;
  },
  legal(position) {
    const battle = readBattleshipPosition(position);
    if (!battle) return [];
    const cells = untargetedCells(battle);
    if (cells.length === 0) return [];
    const powerProposals = hasPowers(battle.mode)
      ? availablePowers(battle, battle.turn).flatMap((round) =>
          cells.map((cell) => roundProposal(round, cell))
        )
      : [];
    if (isSalvo(battle.mode)) {
      const count = salvoShotCount(battle, cells.length);
      if (count <= 1) return [...cells, ...powerProposals];
      return [salvoProposal(cells.slice(0, count)), ...powerProposals];
    }
    return [...cells, ...powerProposals];
  },
  canWin: (position, side) => {
    const winner = requirePosition(position).winner;
    return winner === null || winner === side;
  },
  moves(position) {
    const { actions, mode } = requirePosition(position);
    return actions.map((action, index) => ({
      label: roundLabel(action),
      before: encodeBattleshipPosition(actions.slice(0, index), mode),
      after: encodeBattleshipPosition(actions.slice(0, index + 1), mode),
    }));
  },
};
