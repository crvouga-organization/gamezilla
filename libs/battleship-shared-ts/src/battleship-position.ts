import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  ALL_CELLS,
  type BoardSpec,
  boardFor,
  type ShipId,
  shipLength,
} from './battleship-board';
import { validateReveal } from './battleship-reveal';
import {
  actionMode,
  type BattleMode,
  hasPowers,
  isSalvo,
  keepsTurn,
  type Power,
  type Round,
  roundCells,
} from './battleship-rounds';
import { salvoShotCount } from './battleship-salvo';
import {
  blockedTargetCells,
  positionMode,
  positionPrefix,
  sunkCellsConsistent,
  sunkCellsConsistentFromHits,
  updateUnclaimedHits,
} from './position-helpers';
import { hiddenHullsConsistent } from './hidden-hulls';
import {
  BATTLESHIP_PREFIX,
  BATTLESHIP_REASON,
  type BattleshipPosition,
  type BattleshipSide,
  otherSide,
  parseRound,
  parseShotAction,
  roundLabel,
  type Shot,
  type ShotOutcome,
  shotAction,
  shotLabel,
  strongestShot,
} from './shot-codec';

export type { BattleshipPosition, BattleshipSide, Shot, ShotOutcome };
export {
  BATTLESHIP_PREFIX,
  BATTLESHIP_REASON,
  otherSide,
  parseRound,
  parseShotAction,
  roundLabel,
  shotAction,
  shotLabel,
  strongestShot,
};

const MAX_ACTIONS = 2 * ALL_CELLS.length;
const MAX_ACTION_LENGTH = 512;

function emptyBattle(mode: BattleMode): BattleshipPosition {
  return {
    actions: [],
    shots: { white: [], black: [] },
    turn: 'white',
    winner: null,
    ...(mode === 'classic' ? {} : { mode, spent: { white: [], black: [] } }),
  };
}

type ReplaySideState = {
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

function emptyReplaySideState(mode: BattleMode): ReplaySideState {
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
}

function applyReplayHit(
  state: ReplaySideState,
  shot: Shot
): { readonly won: boolean } | null {
  if (!sunkCellsConsistentFromHits(state.unclaimedHits, shot)) return null;
  if (shot.ship !== undefined && state.sunkShips.has(shot.ship)) return null;
  const nextHits = state.hits + 1;
  if (nextHits > state.board.total) return null;
  const sunkDelta = shot.ship === undefined ? 0 : 1;
  const nextSunkCount = state.sunkShips.size + sunkDelta;
  const lengthDelta = shot.ship === undefined ? 0 : shipLength(shot.ship);
  const nextSunkLength = state.sunkLength + lengthDelta;
  if (
    nextSunkLength > nextHits ||
    (nextSunkCount === state.board.ships.length) !==
      (nextHits === state.board.total)
  ) {
    return null;
  }
  state.hits = nextHits;
  updateUnclaimedHits(state.unclaimedHits, shot);
  if (shot.ship !== undefined) {
    state.sunkShips.add(shot.ship);
    state.sunkLength = nextSunkLength;
  }
  return { won: nextSunkCount === state.board.ships.length };
}

function stepReplayShot(
  state: ReplaySideState,
  shot: Shot,
  expectedCell: string | undefined
): { readonly won: boolean; readonly hit: boolean } | null {
  if (shot.cell !== expectedCell || state.shotCells.has(shot.cell)) return null;
  if (shot.outcome === 'miss') return { won: false, hit: false };
  if (!hiddenHullsConsistent(state.shots, shot)) return null;
  const outcome = applyReplayHit(state, shot);
  return outcome === null ? null : { won: outcome.won, hit: true };
}

function storeReplayShot(
  state: ReplaySideState,
  shot: Shot,
  index: number,
  volleyLength: number
): void {
  state.shotCells.add(shot.cell);
  const roundSize =
    volleyLength > 1 && index === volleyLength - 1 ? volleyLength : undefined;
  state.shots.push(roundSize === undefined ? shot : { ...shot, roundSize });
}

function recordReplayShots(
  state: ReplaySideState,
  shots: readonly Shot[],
  expected: readonly string[]
): { readonly won: boolean; readonly hit: boolean } | null {
  let won = false;
  let hit = false;
  for (const [index, shot] of shots.entries()) {
    if (won) return null;
    const step = stepReplayShot(state, shot, expected[index]);
    if (step === null) return null;
    won = step.won;
    hit ||= step.hit;
    storeReplayShot(state, shot, index, shots.length);
  }
  if (!won && shots.length !== expected.length) return null;
  return { won, hit };
}

function isRoundAllowedForReplay(args: {
  readonly round: Round;
  readonly salvo: boolean;
  readonly powers: boolean;
  readonly expectedSalvo: number;
  readonly spent: ReadonlySet<Power>;
}): boolean {
  if (args.round === 'salvo') return args.salvo;
  if (args.round === 'single') return !args.salvo || args.expectedSalvo === 1;
  return args.powers && !args.spent.has(args.round);
}

function parseReplayTurn(args: {
  readonly state: ReplaySideState;
  readonly action: string;
  readonly mode: BattleMode;
  readonly expectedSalvo: number;
}) {
  if (
    args.action.length > MAX_ACTION_LENGTH ||
    actionMode(args.action) !== args.mode
  )
    return null;
  const parsed = parseRound(args.action);
  const anchor = parsed?.shots[0];
  if (!parsed || !anchor) return null;
  const allowed = isRoundAllowedForReplay({
    round: parsed.round,
    salvo: isSalvo(args.mode),
    powers: hasPowers(args.mode),
    expectedSalvo: args.expectedSalvo,
    spent: args.state.spentSet,
  });
  return allowed ? { parsed, anchor } : null;
}

function expectedCellsForRound(
  round: Round,
  shots: readonly Shot[],
  anchorCell: string,
  target: { blocked: ReadonlySet<string>; mode: BattleMode | undefined }
): readonly string[] {
  if (round === 'salvo') return shots.map((shot) => shot.cell);
  if (round === 'single') return [anchorCell];
  return roundCells(round, anchorCell, target.blocked, target.mode);
}

function exceedsBudget(round: Round, shots: readonly Shot[], budget: number) {
  return round === 'salvo' && shots.length > budget;
}
function applyReplayTurn(args: {
  readonly state: ReplaySideState;
  readonly opponentSunk: number;
  readonly action: string;
  readonly mode: BattleMode;
}): { readonly won: boolean; readonly hit: boolean } | null {
  const { state, opponentSunk, action, mode } = args;
  const blocked = blockedTargetCells(state.shots, mode);
  const remaining = state.board.cells.length - blocked.size;
  const expectedSalvo = Math.min(
    Math.max(1, state.board.ships.length - opponentSunk),
    remaining
  );
  const turn = parseReplayTurn({ state, action, mode, expectedSalvo });
  if (turn === null) return null;
  const { round, shots } = turn.parsed;
  if (shots.some((shot) => blocked.has(shot.cell))) return null;
  if (exceedsBudget(round, shots, expectedSalvo)) return null;
  const expected = expectedCellsForRound(round, shots, turn.anchor.cell, {
    blocked,
    mode,
  });
  const outcome = recordReplayShots(state, shots, expected);
  if (outcome === null) return null;
  if (round === 'salvo' && !outcome.won && shots.length !== expectedSalvo)
    return null;
  if (round !== 'single' && round !== 'salvo') {
    state.spent.push(round);
    state.spentSet.add(round);
  }
  return outcome;
}

function nextReplayTurn(
  mode: BattleMode,
  mover: BattleshipSide,
  outcome: { readonly won: boolean; readonly hit: boolean }
): BattleshipSide {
  return keepsTurn(mode) && outcome.hit && !outcome.won
    ? mover
    : otherSide(mover);
}

function buildReplaySuffix(
  mode: BattleMode,
  lastMover: BattleshipSide | undefined,
  sides: Record<BattleshipSide, ReplaySideState>
) {
  if (mode === 'classic') return {};
  return {
    mode,
    ...(lastMover !== undefined ? { lastMover } : {}),
    spent: { white: sides.white.spent, black: sides.black.spent },
  };
}

export function replayBattleship(
  actions: readonly string[],
  mode: BattleMode = actionMode(actions[0] ?? '')
): BattleshipPosition | null {
  if (actions.length > MAX_ACTIONS) return null;
  const sides: Record<BattleshipSide, ReplaySideState> = {
    white: emptyReplaySideState(mode),
    black: emptyReplaySideState(mode),
  };
  let turn: BattleshipSide = 'white';
  let winner: BattleshipSide | null = null;
  let lastMover: BattleshipSide | undefined;
  for (const action of actions) {
    if (winner !== null) return null;
    const mover: BattleshipSide = turn;
    const outcome = applyReplayTurn({
      state: sides[mover],
      opponentSunk: sides[otherSide(mover)].sunkShips.size,
      action,
      mode,
    });
    if (outcome === null || (action.includes('~') && !outcome.won)) return null;
    if (mode !== 'classic') lastMover = mover;
    turn = nextReplayTurn(mode, mover, outcome);
    winner = outcome.won ? mover : null;
  }
  const battle: BattleshipPosition = {
    actions: [...actions],
    shots: { white: sides.white.shots, black: sides.black.shots },
    turn,
    winner,
    ...buildReplaySuffix(mode, lastMover, sides),
  };
  return validateReveal(battle);
}
const READ_POSITIONS = new Map<string, BattleshipPosition>();
const MAX_READ_POSITIONS = 256;

function stepHitStatus(
  shots: readonly Shot[],
  shot: Shot,
  board: BoardSpec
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
  if (nextHits > board.total) return { ok: false, won: false };
  const [addedSunk, addedLen] =
    shot.ship === undefined ? [0, 0] : [1, shipLength(shot.ship)];
  const nextSunkCount = sunkCount + addedSunk;
  const nextSunkLength = sunkLength + addedLen;
  if (
    nextSunkLength > nextHits ||
    (nextSunkCount === board.ships.length) !== (nextHits === board.total)
  ) {
    return { ok: false, won: false };
  }
  return { ok: true, won: nextSunkCount === board.ships.length };
}

function stepConsistent(
  shots: readonly Shot[],
  shot: Shot,
  board: BoardSpec
): { readonly ok: boolean; readonly won: boolean } {
  for (const prior of shots) {
    if (prior.cell === shot.cell) return { ok: false, won: false };
  }
  if (shot.outcome === 'miss') return { ok: true, won: false };
  if (!sunkCellsConsistent(shots, shot)) return { ok: false, won: false };
  if (!hiddenHullsConsistent(shots, shot)) return { ok: false, won: false };
  return stepHitStatus(shots, shot, board);
}

export function availableRound(
  battle: BattleshipPosition,
  round: Round
): boolean {
  if (round === 'salvo') return isSalvo(battle.mode);
  if (round === 'single')
    return (
      !isSalvo(battle.mode) ||
      salvoShotCount(battle, untargetedCells(battle).length) === 1
    );
  return hasPowers(battle.mode) && !battle.spent?.[battle.turn].includes(round);
}

function validateRound(prev: BattleshipPosition, action: string) {
  const parsed = parseRound(action);
  const anchor = parsed?.shots[0];
  if (!parsed || !anchor || !availableRound(prev, parsed.round)) return null;
  const prior = prev.shots[prev.turn];
  const { round, shots } = parsed;
  const blocked = blockedTargetCells(prior, prev.mode);
  if (shots.some((shot) => blocked.has(shot.cell))) return null;
  const budget = salvoShotCount(
    prev,
    boardFor(prev.mode).cells.length - blocked.size
  );
  if (exceedsBudget(round, shots, budget)) return null;
  const expected = expectedCellsForRound(round, shots, anchor.cell, {
    blocked,
    mode: prev.mode,
  });
  const resolved = resolveVolley(prior, expected, parsed, boardFor(prev.mode));
  if (
    resolved !== null &&
    round === 'salvo' &&
    !resolved.won &&
    shots.length !== budget
  )
    return null;
  return resolved;
}
function resolveVolley(
  prior: readonly Shot[],
  expected: readonly string[],
  { shots, round }: NonNullable<ReturnType<typeof parseRound>>,
  board: BoardSpec
) {
  const volley = [...prior];
  let won = false;
  let hit = false;
  for (const [index, shot] of shots.entries()) {
    if (won || shot.cell !== expected[index]) return null;
    const status = stepConsistent(volley, shot, board);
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
    round === 'single' || round === 'salvo'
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
    action.length > MAX_ACTION_LENGTH ||
    actionMode(action) !== mode
  )
    return null;
  const result = validateRound(prev, action);
  if (!result) return null;
  const { round, volley, hit, won } = result;
  const mover = prev.turn;
  const battle: BattleshipPosition = {
    ...prev,
    actions: [...prev.actions, action],
    shots: { ...prev.shots, [mover]: volley },
    turn: keepsTurn(mode) && hit && !won ? mover : otherSide(mover),
    winner: won ? mover : null,
    ...updateInventory(prev, round),
  };
  return validateReveal(battle);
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
  if (!mode || position.length > MAX_ACTIONS * (MAX_ACTION_LENGTH + 1) + 32)
    return null;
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
  const targeted = blockedTargetCells(battle.shots[battle.turn], battle.mode);
  return boardFor(battle.mode).cells.filter((cell) => !targeted.has(cell));
}
