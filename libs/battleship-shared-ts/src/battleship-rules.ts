import type {
  GameRules,
  GameSetups,
  PlayedPosition,
  PrivateSetupRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { FLEET_CELL_COUNT } from './battleship-board';
import {
  acceptFleet,
  type Fleet,
  parseFleet,
  randomFleet,
  shipAt,
} from './battleship-fleet';
import {
  advanceBattleshipPosition,
  availableRound,
  BATTLESHIP_REASON,
  type BattleshipPosition,
  encodeBattleshipPosition,
  otherSide,
  parseRound,
  readBattleshipPosition,
  roundLabel,
  type Shot,
  shotAction,
  untargetedCells,
} from './battleship-position';
import {
  actionMode,
  changeMode,
  hasPowers,
  isSalvo,
  keepsTurn,
  POWERS,
  parseProposal,
  roundCells,
  roundProposal,
} from './battleship-rounds';
import { salvoProposal, salvoShotCount } from './battleship-salvo';

export const BATTLESHIP_ID = 'battleship';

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
  const targeted = new Set(battle.shots[battle.turn].map((s) => s.cell));
  if (request.round === 'salvo') {
    const needed = salvoShotCount(battle);
    if (
      request.cells.length !== needed ||
      request.cells.some((cell) => targeted.has(cell))
    )
      return null;
    return { round: 'salvo', cells: request.cells };
  }
  const cells = roundCells(request.round, request.cell, targeted);
  return cells.length > 0 ? { round: request.round, cells } : null;
}

export function canProposeBattleshipShot(
  position: string,
  proposal: string
): boolean {
  const battle = readBattleshipPosition(position);
  return battle !== null && proposedCells(battle, proposal) !== null;
}

export function resolveBattleshipShot(
  position: string,
  proposal: string,
  setups: GameSetups
): string | null {
  const battle = readBattleshipPosition(position);
  if (!battle) return null;
  const planned = proposedCells(battle, proposal);
  if (!planned) return null;
  const mode = battle.mode ?? 'classic';
  const fleet = parseFleet(setups[otherSide(battle.turn)]);
  if (!fleet) return null;
  const revealSunkCells = mode === 'classic' || isSalvo(mode);
  const body = roundOutcomes(
    fleet,
    planned.cells,
    battle.shots[battle.turn],
    revealSunkCells
  );
  return mode === 'classic' ? body : `${mode}/${planned.round}/${body}`;
}
function roundOutcomes(
  fleet: Fleet,
  cells: readonly string[],
  prior: readonly Shot[],
  revealSunkCells: boolean
): string {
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
    if (hits.size === FLEET_CELL_COUNT) break;
  }
  return results.join('+');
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
    const prior = new Set(board.shots[board.turn].map((entry) => entry.cell));
    if (choice.round === 'single') {
      if (prior.has(choice.cell))
        return 'already chosen: ' + choice.cell.toUpperCase();
      if (isSalvo(board.mode) && salvoShotCount(board) > 1)
        return `choose ${salvoShotCount(board)} cells for your salvo`;
      return undefined;
    }
    if (choice.round === 'salvo') {
      const repeated = choice.cells.find((cell) => prior.has(cell));
      if (repeated !== undefined)
        return 'already chosen: ' + repeated.toUpperCase();
      const needed = salvoShotCount(board);
      if (choice.cells.length !== needed)
        return `choose ${needed} cells for your salvo`;
    }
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
    const actions = [...battle.actions, action];
    const nextPosition = encodeBattleshipPosition(
      actions,
      battle.mode ?? 'classic'
    );
    const next = advanceBattleshipPosition(battle, action, nextPosition);
    return next ? played(next, action, nextPosition, actions.join(',')) : null;
  },
  replay(actions, ply) {
    const mode = actionMode(actions[0] ?? '');
    const taken = actions.slice(0, ply);
    const position = encodeBattleshipPosition(taken, mode);
    if (taken.includes('') || readBattleshipPosition(position) === null)
      throw new Error('Invalid Battleship action history');
    return position;
  },
  legal(position) {
    const battle = readBattleshipPosition(position);
    if (!battle) return [];
    const cells = untargetedCells(battle);
    if (cells.length === 0) return [];
    const powerProposals = hasPowers(battle.mode)
      ? POWERS.filter(
          (round) => !battle.spent?.[battle.turn].includes(round)
        ).flatMap((round) => cells.map((cell) => roundProposal(round, cell)))
      : [];
    if (isSalvo(battle.mode)) {
      const count = salvoShotCount(battle);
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
