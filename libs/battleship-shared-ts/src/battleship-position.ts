import {
  actionMode,
  type BattleMode,
  hasPowers,
  isPower,
  keepsTurn,
  type Power,
  type Round,
  roundCells,
} from './battleship-rounds';
export type BattleshipSide = 'white' | 'black';

import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  CELLS,
  cellLabel,
  FLEET_CELL_COUNT,
  isCell,
  isShipId,
  SHIP_IDS,
  type ShipId,
  shipLength,
} from './battleship-board';
import { ORIENTATIONS, placementCells } from './battleship-fleet';

export const BATTLESHIP_PREFIX = 'bs:1:';
export const BATTLESHIP_REASON = 'fleet sunk';
const MAX_ACTIONS = 2 * CELLS.length;
export type ShotOutcome = 'miss' | 'hit' | 'sunk';
export type Shot = {
  readonly cell: string;
  readonly outcome: ShotOutcome;
  readonly ship?: ShipId;
  readonly cells?: readonly string[];
  readonly roundSize?: number;
};
const SHOTS = new Map<string, Shot>(
  CELLS.flatMap((cell) => {
    const shots: Shot[] = [
      { cell, outcome: 'miss' },
      { cell, outcome: 'hit' },
      ...SHIP_IDS.map((ship): Shot => ({ cell, outcome: 'sunk', ship })),
    ];
    return shots.map((shot): [string, Shot] => [
      shotAction(shot),
      Object.freeze(shot),
    ]);
  })
);
export type BattleshipPosition = {
  readonly mode?: BattleMode;
  readonly lastMover?: BattleshipSide;
  readonly spent?: Readonly<Record<BattleshipSide, readonly Power[]>>;
  readonly actions: readonly string[];
  readonly shots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
  readonly turn: BattleshipSide;
  readonly winner: BattleshipSide | null;
};
export function otherSide(side: BattleshipSide): BattleshipSide {
  return side === 'white' ? 'black' : 'white';
}
export function parseShotAction(action: string): Shot | null {
  const [cell, outcome, ship, list, extra] = action.split(':', 5);
  if (list === undefined) return SHOTS.get(action) ?? null;
  if (
    extra !== undefined ||
    cell === undefined ||
    !isCell(cell) ||
    outcome !== 'sunk' ||
    ship === undefined ||
    !isShipId(ship)
  )
    return null;
  const cells = list.split('+');
  return cells.every(isCell)
    ? Object.freeze({ cell, outcome, ship, cells: Object.freeze(cells) })
    : null;
}
export function shotAction(shot: Shot): string {
  if (shot.outcome !== 'sunk') return `${shot.cell}:${shot.outcome}`;
  const sink = `${shot.cell}:sunk:${shot.ship}`;
  return shot.cells === undefined ? sink : `${sink}:${shot.cells.join('+')}`;
}
export function shotLabel(shot: Shot): string {
  return `${cellLabel(shot.cell)} ${shot.outcome}`;
}
export function parseRound(
  action: string
): { round: Round; shots: readonly Shot[] } | null {
  const mode = actionMode(action);
  if (mode === 'classic') {
    const shot = parseShotAction(action);
    return shot ? { round: 'single', shots: [shot] } : null;
  }
  const [, round, body, ...extra] = action.split('/');
  if (
    !body ||
    extra.length ||
    !round ||
    (round !== 'single' && !isPower(round))
  )
    return null;
  const shots: Shot[] = [];
  for (const token of body.split('+')) {
    const shot = SHOTS.get(token);
    if (!shot) return null;
    shots.push(shot);
  }
  return { round, shots };
}
export function roundLabel(action: string): string {
  const { round, shots } = present(parseRound(action), 'resolved round');
  const label = shots.map(shotLabel).join(' · ');
  return round === 'single' ? label : `${round} · ${label}`;
}
export function strongestShot(action: string): Shot | null {
  const shots = parseRound(action)?.shots;
  return (
    shots?.find((shot) => shot.outcome === 'sunk') ??
    shots?.find((shot) => shot.outcome === 'hit') ??
    shots?.[0] ??
    null
  );
}
function emptyBattle(mode: BattleMode): BattleshipPosition {
  return {
    actions: [],
    shots: { white: [], black: [] },
    turn: 'white',
    winner: null,
    ...(mode === 'classic' ? {} : { mode, spent: { white: [], black: [] } }),
  };
}
function sunkCellsConsistentFromHits(
  hitCells: ReadonlySet<string>,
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
    cells.every((at) => at === cell || hitCells.has(at))
  );
}

type ReplaySideState = {
  readonly shots: Shot[];
  readonly shotCells: Set<string>;
  readonly hitCells: Set<string>;
  hits: number;
  readonly sunkShips: Set<ShipId>;
  sunkLength: number;
  readonly spent: Power[];
  readonly spentSet: Set<Power>;
};

function emptyReplaySideState(): ReplaySideState {
  return {
    shots: [],
    shotCells: new Set<string>(),
    hitCells: new Set<string>(),
    hits: 0,
    sunkShips: new Set<ShipId>(),
    sunkLength: 0,
    spent: [],
    spentSet: new Set<Power>(),
  };
}

export function replayBattleship(
  actions: readonly string[],
  mode: BattleMode = actionMode(actions[0] ?? '')
): BattleshipPosition | null {
  if (actions.length > MAX_ACTIONS) return null;
  const powers = hasPowers(mode);
  const sides: Record<BattleshipSide, ReplaySideState> = {
    white: emptyReplaySideState(),
    black: emptyReplaySideState(),
  };
  let turn: BattleshipSide = 'white';
  let winner: BattleshipSide | null = null;
  let lastMover: BattleshipSide | undefined;
  for (const action of actions) {
    if (winner !== null || action.length > 256 || actionMode(action) !== mode)
      return null;
    const mover = turn;
    const state = sides[mover];
    const parsed = parseRound(action);
    const anchor = parsed?.shots[0];
    if (
      !parsed ||
      !anchor ||
      (parsed.round !== 'single' &&
        (!powers || state.spentSet.has(parsed.round)))
    )
      return null;
    const expected =
      parsed.round === 'single'
        ? [anchor.cell]
        : roundCells(parsed.round, anchor.cell, state.shotCells);
    let won = false;
    let hit = false;
    for (const [index, shot] of parsed.shots.entries()) {
      if (won || shot.cell !== expected[index]) return null;
      if (state.shotCells.has(shot.cell)) return null;
      if (shot.outcome !== 'miss') {
        if (!sunkCellsConsistentFromHits(state.hitCells, shot)) return null;
        if (shot.ship !== undefined && state.sunkShips.has(shot.ship))
          return null;
        const nextHits = state.hits + 1;
        if (nextHits > FLEET_CELL_COUNT) return null;
        const nextSunkCount =
          state.sunkShips.size + (shot.ship === undefined ? 0 : 1);
        const nextSunkLength =
          state.sunkLength +
          (shot.ship === undefined ? 0 : shipLength(shot.ship));
        if (
          nextSunkLength > nextHits ||
          (nextSunkCount === SHIP_IDS.length) !==
            (nextHits === FLEET_CELL_COUNT)
        )
          return null;
        state.hits = nextHits;
        if (shot.ship === undefined) state.hitCells.add(shot.cell);
        else {
          state.sunkShips.add(shot.ship);
          state.sunkLength = nextSunkLength;
        }
        won = nextSunkCount === SHIP_IDS.length;
        hit = true;
      }
      state.shotCells.add(shot.cell);
      state.shots.push(
        parsed.shots.length > 1 && index === parsed.shots.length - 1
          ? { ...shot, roundSize: parsed.shots.length }
          : shot
      );
    }
    if (!won && parsed.shots.length !== expected.length) return null;
    if (powers) {
      lastMover = mover;
      if (parsed.round !== 'single') {
        state.spent.push(parsed.round);
        state.spentSet.add(parsed.round);
      }
    }
    turn = keepsTurn(mode) && hit && !won ? mover : otherSide(mover);
    winner = won ? mover : null;
  }
  return {
    actions: [...actions],
    shots: { white: sides.white.shots, black: sides.black.shots },
    turn,
    winner,
    ...(mode === 'classic'
      ? {}
      : {
          mode,
          ...(lastMover !== undefined ? { lastMover } : {}),
          spent: { white: sides.white.spent, black: sides.black.spent },
        }),
  };
}
function positionPrefix(mode: BattleMode): string {
  return mode === 'classic' ? BATTLESHIP_PREFIX : `bs:2:${mode}:`;
}
function positionMode(position: string): BattleMode | null {
  if (position.startsWith(BATTLESHIP_PREFIX)) return 'classic';
  for (const mode of ['streak', 'arcade', 'combo'] as const)
    if (position.startsWith(positionPrefix(mode))) return mode;
  return null;
}
const READ_POSITIONS = new Map<string, BattleshipPosition>();
const MAX_READ_POSITIONS = 256;

function stepHitStatus(
  shots: readonly Shot[],
  shot: Shot
): { readonly ok: boolean; readonly won: boolean } {
  let hits = 0;
  let sunkCount = 0;
  let sunkLength = 0;
  for (const prior of shots) {
    if (prior.outcome === 'miss') continue;
    hits += 1;
    if (prior.ship === undefined) continue;
    if (prior.ship === shot.ship) return { ok: false, won: false };
    sunkCount += 1;
    sunkLength += shipLength(prior.ship);
  }
  const nextHits = hits + 1;
  if (nextHits > FLEET_CELL_COUNT) return { ok: false, won: false };
  const [addedSunk, addedLen] =
    shot.ship === undefined ? [0, 0] : [1, shipLength(shot.ship)];
  const nextSunkCount = sunkCount + addedSunk;
  const nextSunkLength = sunkLength + addedLen;
  if (
    nextSunkLength > nextHits ||
    (nextSunkCount === SHIP_IDS.length) !== (nextHits === FLEET_CELL_COUNT)
  ) {
    return { ok: false, won: false };
  }
  return { ok: true, won: nextSunkCount === SHIP_IDS.length };
}

function sunkCellsConsistent(
  shots: readonly Shot[],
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
    cells.every(
      (at) =>
        at === cell ||
        shots.some((prior) => prior.cell === at && prior.outcome === 'hit')
    )
  );
}

function stepConsistent(
  shots: readonly Shot[],
  shot: Shot
): { readonly ok: boolean; readonly won: boolean } {
  for (const prior of shots) {
    if (prior.cell === shot.cell) return { ok: false, won: false };
  }
  if (shot.outcome === 'miss') return { ok: true, won: false };
  if (!sunkCellsConsistent(shots, shot)) return { ok: false, won: false };
  return stepHitStatus(shots, shot);
}

export function availableRound(
  battle: BattleshipPosition,
  round: Round
): boolean {
  return (
    round === 'single' ||
    (hasPowers(battle.mode) && !battle.spent?.[battle.turn].includes(round))
  );
}

function validateRound(prev: BattleshipPosition, action: string) {
  const parsed = parseRound(action);
  const anchor = parsed?.shots[0];
  if (!parsed || !anchor || !availableRound(prev, parsed.round)) return null;
  const prior = prev.shots[prev.turn];
  const { round, shots } = parsed;
  const expected =
    round === 'single'
      ? [anchor.cell]
      : roundCells(round, anchor.cell, new Set(prior.map((shot) => shot.cell)));
  return resolveVolley(prior, expected, shots, round);
}
function resolveVolley(
  prior: readonly Shot[],
  expected: readonly string[],
  shots: readonly Shot[],
  round: Round
) {
  const volley = [...prior];
  let won = false;
  let hit = false;
  for (const [index, shot] of shots.entries()) {
    if (won || shot.cell !== expected[index]) return null;
    const status = stepConsistent(volley, shot);
    if (!status.ok) return null;
    won = status.won;
    hit ||= shot.outcome !== 'miss';
    volley.push(
      shots.length > 1 && index === shots.length - 1
        ? { ...shot, roundSize: shots.length }
        : shot
    );
  }
  if (!won && shots.length !== expected.length) return null;
  return { volley, hit, won, round };
}
function updateInventory(prev: BattleshipPosition, round: Round) {
  if (!prev.spent) return {};
  const mover = prev.turn;
  const spent =
    round === 'single'
      ? prev.spent
      : { ...prev.spent, [mover]: [...prev.spent[mover], round] };
  return { lastMover: mover, spent };
}
function stepBattleship(
  prev: BattleshipPosition,
  action: string
): BattleshipPosition | null {
  const mode = prev.mode ?? 'classic';
  if (
    prev.winner !== null ||
    action.length > 256 ||
    actionMode(action) !== mode
  )
    return null;
  const result = validateRound(prev, action);
  if (!result) return null;
  const { round, volley, hit, won } = result;
  const mover = prev.turn;
  return {
    ...prev,
    actions: [...prev.actions, action],
    shots: { ...prev.shots, [mover]: volley },
    turn: keepsTurn(mode) && hit && !won ? mover : otherSide(mover),
    winner: won ? mover : null,
    ...updateInventory(prev, round),
  };
}
function cachePosition(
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
}

export function advanceBattleshipPosition(
  prev: BattleshipPosition,
  action: string,
  nextPosition: string
): BattleshipPosition | null {
  const cached = READ_POSITIONS.get(nextPosition);
  if (cached !== undefined) return cached;
  const next = stepBattleship(prev, action);
  return next === null ? null : cachePosition(nextPosition, next);
}

export function readBattleshipPosition(
  position: string
): BattleshipPosition | null {
  const known = READ_POSITIONS.get(position);
  if (known !== undefined) return known;
  const mode = positionMode(position);
  if (!mode || position.length > MAX_ACTIONS * 257 + 20) return null;
  const prefix = positionPrefix(mode);
  const body = position.slice(prefix.length);
  if (body.startsWith(',')) return null;
  const split = position.lastIndexOf(',');
  const prev = READ_POSITIONS.get(
    split === -1 ? prefix : position.slice(0, split)
  );
  const battle =
    body === ''
      ? emptyBattle(mode)
      : prev
        ? stepBattleship(prev, split === -1 ? body : position.slice(split + 1))
        : replayBattleship(body.split(','), mode);
  return battle === null ? null : cachePosition(position, battle);
}
export function decodeBattleshipPosition(position: string): BattleshipPosition {
  const battle = readBattleshipPosition(position);
  if (battle === null) throw new Error('Invalid Battleship position');
  return battle;
}
export function encodeBattleshipPosition(
  actions: readonly string[],
  mode: BattleMode = actionMode(actions[0] ?? '')
): string {
  return positionPrefix(mode) + actions.join(',');
}
export function untargetedCells(battle: BattleshipPosition): readonly string[] {
  if (battle.winner !== null) return [];
  const targeted = new Set(battle.shots[battle.turn].map((shot) => shot.cell));
  return CELLS.filter((cell) => !targeted.has(cell));
}
