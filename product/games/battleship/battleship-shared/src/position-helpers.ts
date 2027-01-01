import { present } from '@platform/assert-shared/present';
import {
  type BoardSpec,
  boardFor,
  type ShipId,
  shipLength,
} from './battleship-board';
import { ORIENTATIONS, placementCells } from './battleship-grid';
import {
  actionMode,
  type BattleMode,
  hasPowers,
  isPower,
  POWERS,
  type Power,
  type Round,
  roundCells,
} from './battleship-rounds';
import { hasDrops, isValidBattleMode } from './battleship-salvo';
import { chebyshevNeighbours, isNoTouch, shipHalo } from './battleship-spacing';
import {
  BATTLESHIP_PREFIX,
  type BattleshipPosition,
  type BattleshipSide,
  type ParsedRound,
  type Shot,
} from './shot-codec';

export type DropState = {
  readonly drops: Readonly<Record<BattleshipSide, string | null>>;
  readonly inventory: Readonly<Record<BattleshipSide, readonly Power[]>>;
};

export type ReplaySideState = {
  readonly board: BoardSpec;
  readonly shots: Shot[];
  readonly shotCells: Set<string>;
  readonly unclaimedHits: Set<string>;
  hits: number;
  readonly sunkShips: Set<ShipId>;
  sunkLength: number;
  readonly spent: Power[];
  readonly spentSet: Set<Power>;
};

const EMPTY_DROP_STATE: DropState = {
  drops: { white: null, black: null },
  inventory: { white: [], black: [] },
};

export function sunkCellsConsistentFromHits(
  unclaimedHits: ReadonlySet<string>,
  { cell, cells, ship }: Shot
): boolean {
  if (cells === undefined) return true;
  const bow = cells[0];
  if (bow === undefined || ship === undefined || !cells.includes(cell))
    return false;
  const length = shipLength(ship);
  return (
    cells.length === length &&
    ORIENTATIONS.some((orientation) => {
      const placement = placementCells({ bow, orientation }, length);
      return placement?.every((at, index) => at === cells[index]);
    }) &&
    cells.every((at) => at === cell || unclaimedHits.has(at))
  );
}

export function updateUnclaimedHits(unclaimed: Set<string>, shot: Shot): void {
  if (shot.outcome === 'hit') unclaimed.add(shot.cell);
  for (const cell of shot.cells ?? []) unclaimed.delete(cell);
}

export function sunkCellsConsistent(
  shots: readonly Shot[],
  shot: Shot
): boolean {
  if (shot.cells === undefined) return true;
  const unclaimed = new Set<string>();
  for (const prior of shots) updateUnclaimedHits(unclaimed, prior);
  return sunkCellsConsistentFromHits(unclaimed, shot);
}

const LEGACY_V2_MODES = new Set<string>(['streak', 'arcade', 'combo']);

export function positionPrefix(mode: BattleMode): string {
  if (mode === 'classic') return BATTLESHIP_PREFIX;
  if (mode.includes('!')) return `bs:4:${mode}:`;
  if (LEGACY_V2_MODES.has(mode)) return `bs:2:${mode}:`;
  return `bs:3:${mode}:`;
}

export function positionMode(position: string): BattleMode | null {
  if (position.startsWith(BATTLESHIP_PREFIX)) return 'classic';
  const end = position.indexOf(':', 5);
  const mode = end > 5 ? position.slice(5, end) : '';
  return isValidBattleMode(mode) && position.startsWith(positionPrefix(mode))
    ? mode
    : null;
}

export function clearedHaloForShots(
  shots: readonly Shot[],
  mode?: string
): ReadonlySet<string> {
  if (!mode || mode === 'classic') return new Set();
  const targeted = new Set(shots.map((shot) => shot.cell));
  const cleared = new Set<string>();
  for (const shot of shots) {
    for (const cell of inferredWater(shot, mode)) {
      if (boardFor(mode).contains(cell) && !targeted.has(cell))
        cleared.add(cell);
    }
  }
  return cleared;
}

function inferredWater(shot: Shot, mode?: string): Iterable<string> {
  if (shot.contacts === 0) return chebyshevNeighbours(shot.cell);
  if (isNoTouch(mode) && shot.outcome === 'sunk' && shot.cells)
    return shipHalo(shot.cells);
  return [];
}

export function blockedTargetCells(
  shots: readonly Shot[],
  mode?: string
): ReadonlySet<string> {
  const blocked = new Set(shots.map((shot) => shot.cell));
  if (!mode || mode === 'classic') return blocked;
  for (const shot of shots) {
    for (const cell of inferredWater(shot, mode))
      if (boardFor(mode).contains(cell)) blocked.add(cell);
  }
  return blocked;
}

const blockedByPosition = new WeakMap<
  BattleshipPosition,
  ReadonlySet<string>
>();

function blockedForTurn(battle: BattleshipPosition): ReadonlySet<string> {
  const known = blockedByPosition.get(battle);
  if (known) return known;
  const blocked = blockedTargetCells(battle.shots[battle.turn], battle.mode);
  blockedByPosition.set(battle, blocked);
  return blocked;
}

type Hull = readonly string[];

function possibleHulls(
  ship: ShipId,
  shot: Shot,
  hits: ReadonlySet<string>
): Hull[] {
  if (shot.cells) return [shot.cells];
  const length = shipLength(ship);
  const options: Hull[] = [];
  for (const bow of [...hits, shot.cell]) {
    for (const orientation of ORIENTATIONS) {
      const cells = placementCells({ bow, orientation }, length);
      if (
        cells?.includes(shot.cell) &&
        cells.every((at) => at === shot.cell || hits.has(at))
      )
        options.push(cells);
    }
  }
  return options;
}

function extendAssignments(
  assignments: Set<string>[],
  options: Hull[]
): Set<string>[] {
  const result: Set<string>[] = [];
  for (const taken of assignments) {
    for (const cells of options) {
      if (cells.every((at) => !taken.has(at)))
        result.push(new Set([...taken, ...cells]));
    }
  }
  return result;
}

export function hiddenHullsConsistent(
  prior: readonly Shot[],
  next: Shot
): boolean {
  if (!next.ship) return true;
  if (next.cells && !prior.some((shot) => shot.ship && !shot.cells))
    return true;
  const hits = new Set<string>();
  let assignments = [new Set<string>()];
  for (const shot of [...prior, next]) {
    if (shot.outcome === 'hit') hits.add(shot.cell);
    if (shot.ship)
      assignments = extendAssignments(
        assignments,
        possibleHulls(shot.ship, shot, hits)
      );
  }
  return assignments.length > 0;
}

export function availablePowers(
  battle: BattleshipPosition,
  side: BattleshipSide = battle.turn
): readonly Power[] {
  if (!hasPowers(battle.mode)) return [];
  if (hasDrops(battle.mode)) return battle.inventory?.[side] ?? [];
  return POWERS.filter((power) => !battle.spent?.[side].includes(power));
}

function validateEarned(
  collected: boolean,
  afterSpend: readonly Power[],
  earned: Power | undefined
): readonly Power[] | null {
  if (!collected) return earned === undefined ? afterSpend : null;
  if (earned === undefined || afterSpend.includes(earned)) return null;
  return [...afterSpend, earned];
}

function canSpawnAt(args: {
  readonly mode: BattleMode;
  readonly won: boolean;
  readonly spawn: string;
  readonly currentDrop: string | null;
  readonly inventorySize: number;
  readonly shots: readonly Shot[];
}): boolean {
  const { mode, won, spawn, currentDrop, inventorySize, shots } = args;
  return (
    !won &&
    currentDrop === null &&
    inventorySize < POWERS.length &&
    boardFor(mode).contains(spawn) &&
    !blockedTargetCells(shots, mode).has(spawn)
  );
}

function applyDropTransition(args: {
  readonly mode: BattleMode;
  readonly prev: DropState;
  readonly mover: BattleshipSide;
  readonly nextTurn: BattleshipSide;
  readonly round: Round;
  readonly shots: readonly Shot[];
  readonly allShots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
  readonly won: boolean;
  readonly earned?: Power;
  readonly spawn?: string;
}): DropState | null {
  const { mode, prev, mover, nextTurn, round, shots, allShots, won } = args;
  const currentDrop = prev.drops[mover];
  const collected =
    currentDrop !== null && shots.some((shot) => shot.cell === currentDrop);
  const afterSpend = isPower(round)
    ? prev.inventory[mover].filter((power) => power !== round)
    : prev.inventory[mover];
  const moverInventory = validateEarned(collected, afterSpend, args.earned);
  if (moverInventory === null) return null;
  const inventory = { ...prev.inventory, [mover]: moverInventory };
  const surviving =
    collected ||
    currentDrop === null ||
    blockedTargetCells(allShots[mover], mode).has(currentDrop)
      ? null
      : currentDrop;
  const drops = { ...prev.drops, [mover]: surviving };
  if (args.spawn !== undefined) {
    if (
      !canSpawnAt({
        mode,
        won,
        spawn: args.spawn,
        currentDrop: drops[nextTurn],
        inventorySize: inventory[nextTurn].length,
        shots: allShots[nextTurn],
      })
    )
      return null;
    drops[nextTurn] = args.spawn;
  }
  return { drops, inventory };
}

const READ_POSITIONS = new Map<string, BattleshipPosition>();
const MAX_READ_POSITIONS = 256;

export const positionSupport = {
  blockedForTurn,
  emptyDropState: EMPTY_DROP_STATE,
  readPositions: READ_POSITIONS,
  emptyBattle(mode: BattleMode): BattleshipPosition {
    return {
      actions: [],
      shots: { white: [], black: [] },
      turn: 'white',
      winner: null,
      ...(mode === 'classic'
        ? {}
        : {
            mode,
            spent: { white: [], black: [] },
            ...(hasDrops(mode) ? EMPTY_DROP_STATE : {}),
          }),
    };
  },
  expectedCellsForRound(
    round: Round,
    shots: readonly Shot[],
    anchorCell: string,
    target: { blocked: ReadonlySet<string>; mode: BattleMode | undefined }
  ): readonly string[] {
    if (round === 'salvo') return shots.map((shot) => shot.cell);
    if (round === 'single') return [anchorCell];
    return roundCells(round, anchorCell, target.blocked, target.mode);
  },
  exceedsBudget(round: Round, shots: readonly Shot[], budget: number) {
    return round === 'salvo' && shots.length > budget;
  },
  updateInventory(prev: BattleshipPosition, round: Round) {
    if (!prev.spent) return {};
    const mover = prev.turn;
    const spent =
      round === 'single' || round === 'salvo' || hasDrops(prev.mode)
        ? prev.spent
        : { ...prev.spent, [mover]: [...prev.spent[mover], round] };
    return { lastMover: mover, spent };
  },
  emptyReplaySideState(mode: BattleMode): ReplaySideState {
    return {
      board: boardFor(mode),
      shots: [],
      shotCells: new Set<string>(),
      unclaimedHits: new Set<string>(),
      hits: 0,
      sunkShips: new Set<ShipId>(),
      sunkLength: 0,
      spent: [],
      spentSet: new Set<Power>(),
    };
  },
  storeReplayShot(
    state: ReplaySideState,
    shot: Shot,
    index: number,
    volleyLength: number
  ): void {
    state.shotCells.add(shot.cell);
    const roundSize =
      volleyLength > 1 && index === volleyLength - 1 ? volleyLength : undefined;
    state.shots.push(roundSize === undefined ? shot : { ...shot, roundSize });
  },
  buildReplaySuffix(
    mode: BattleMode,
    lastMover: BattleshipSide | undefined,
    sides: Record<BattleshipSide, ReplaySideState>,
    dropState: DropState | undefined
  ) {
    if (mode === 'classic') return {};
    return {
      mode,
      ...(lastMover !== undefined ? { lastMover } : {}),
      spent: { white: sides.white.spent, black: sides.black.spent },
      ...(dropState === undefined ? {} : dropState),
    };
  },
  cachePosition(
    position: string,
    battle: BattleshipPosition
  ): BattleshipPosition {
    if (READ_POSITIONS.size === MAX_READ_POSITIONS)
      READ_POSITIONS.delete(
        present(
          READ_POSITIONS.keys().next().value,
          'READ_POSITIONS.keys().next().value'
        )
      );
    READ_POSITIONS.set(position, battle);
    return battle;
  },
  untargetedCells(battle: BattleshipPosition): readonly string[] {
    if (battle.winner !== null) return [];
    const targeted = blockedForTurn(battle);
    return boardFor(battle.mode).cells.filter((cell) => !targeted.has(cell));
  },
  encodeBattleshipPosition(
    actions: readonly string[],
    mode: BattleMode = actionMode(actions[0] ?? '')
  ): string {
    return positionPrefix(mode) + actions.join(',');
  },
  stepDropState(args: {
    readonly mode: BattleMode;
    readonly prev: DropState | undefined;
    readonly mover: BattleshipSide;
    readonly nextTurn: BattleshipSide;
    readonly parsed: ParsedRound;
    readonly allShots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
    readonly won: boolean;
  }):
    | { readonly ok: true; readonly state?: DropState }
    | { readonly ok: false } {
    if (!hasDrops(args.mode)) return { ok: true };
    const { parsed } = args;
    const next = applyDropTransition({
      mode: args.mode,
      prev: args.prev ?? EMPTY_DROP_STATE,
      mover: args.mover,
      nextTurn: args.nextTurn,
      round: parsed.round,
      shots: parsed.shots,
      allShots: args.allShots,
      won: args.won,
      ...(parsed.earned === undefined ? {} : { earned: parsed.earned }),
      ...(parsed.spawn === undefined ? {} : { spawn: parsed.spawn }),
    });
    return next === null ? { ok: false } : { ok: true, state: next };
  },
};
