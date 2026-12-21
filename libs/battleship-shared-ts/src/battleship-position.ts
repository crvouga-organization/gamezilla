import {
  ALL_CELLS,
  type BoardSpec,
  boardFor,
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
} from './battleship-rounds';
import { hasDrops, salvoShotCount } from './battleship-salvo';
import {
  availablePowers,
  blockedTargetCells,
  type DropState,
  hiddenHullsConsistent,
  positionMode,
  positionPrefix,
  positionSupport,
  type ReplaySideState,
  sunkCellsConsistent,
  sunkCellsConsistentFromHits,
  updateUnclaimedHits,
} from './position-helpers';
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
export const { encodeBattleshipPosition, untargetedCells } = positionSupport;
export {
  availablePowers,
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
    positionSupport.storeReplayShot(state, shot, index, shots.length);
  }
  if (!won && shots.length !== expected.length) return null;
  return { won, hit };
}

function isRoundAllowedForReplay(args: {
  readonly round: Round;
  readonly salvo: boolean;
  readonly powers: boolean;
  readonly drops: boolean;
  readonly expectedSalvo: number;
  readonly spent: ReadonlySet<Power>;
  readonly inventory: readonly Power[];
}): boolean {
  if (args.round === 'salvo') return args.salvo;
  if (args.round === 'single') return !args.salvo || args.expectedSalvo === 1;
  if (args.drops) return args.powers && args.inventory.includes(args.round);
  return args.powers && !args.spent.has(args.round);
}

function parseReplayTurn(args: {
  readonly state: ReplaySideState;
  readonly action: string;
  readonly mode: BattleMode;
  readonly expectedSalvo: number;
  readonly inventory: readonly Power[];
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
    drops: hasDrops(args.mode),
    expectedSalvo: args.expectedSalvo,
    spent: args.state.spentSet,
    inventory: args.inventory,
  });
  return allowed ? { parsed, anchor } : null;
}

function spendReplayPower(
  state: ReplaySideState,
  round: Round,
  mode: BattleMode
) {
  if (round === 'single' || round === 'salvo' || hasDrops(mode)) return;
  state.spent.push(round);
  state.spentSet.add(round);
}

function applyReplayTurn(args: {
  readonly state: ReplaySideState;
  readonly opponentSunk: number;
  readonly action: string;
  readonly mode: BattleMode;
  readonly inventory: readonly Power[];
}) {
  const { state, opponentSunk, action, mode, inventory } = args;
  const blocked = blockedTargetCells(state.shots, mode);
  const expectedSalvo = Math.min(
    Math.max(1, state.board.ships.length - opponentSunk),
    state.board.cells.length - blocked.size
  );
  const turn = parseReplayTurn({
    state,
    action,
    mode,
    expectedSalvo,
    inventory,
  });
  if (turn === null) return null;
  const { round, shots } = turn.parsed;
  if (
    shots.some((shot) => blocked.has(shot.cell)) ||
    positionSupport.exceedsBudget(round, shots, expectedSalvo)
  )
    return null;
  const expected = positionSupport.expectedCellsForRound(
    round,
    shots,
    turn.anchor.cell,
    { blocked, mode }
  );
  const outcome = recordReplayShots(state, shots, expected);
  if (
    outcome === null ||
    (round === 'salvo' && !outcome.won && shots.length !== expectedSalvo)
  )
    return null;
  spendReplayPower(state, round, mode);
  return { ...outcome, parsed: turn.parsed };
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

function replayStep(args: {
  readonly sides: Record<BattleshipSide, ReplaySideState>;
  readonly dropState: DropState | undefined;
  readonly turn: BattleshipSide;
  readonly action: string;
  readonly mode: BattleMode;
}) {
  const { sides, dropState, turn: mover, action, mode } = args;
  const outcome = applyReplayTurn({
    state: sides[mover],
    opponentSunk: sides[otherSide(mover)].sunkShips.size,
    action,
    mode,
    inventory: dropState?.inventory[mover] ?? [],
  });
  if (outcome === null || (action.includes('~') && !outcome.won)) return null;
  const nextTurn = nextReplayTurn(mode, mover, outcome);
  const drops = positionSupport.stepDropState({
    mode,
    prev: dropState,
    mover,
    nextTurn,
    parsed: outcome.parsed,
    allShots: { white: sides.white.shots, black: sides.black.shots },
    won: outcome.won,
  });
  return drops.ok
    ? { nextTurn, won: outcome.won, dropState: drops.state }
    : null;
}

export function replayBattleship(
  actions: readonly string[],
  mode: BattleMode = actionMode(actions[0] ?? '')
): BattleshipPosition | null {
  if (actions.length > MAX_ACTIONS) return null;
  const sides: Record<BattleshipSide, ReplaySideState> = {
    white: positionSupport.emptyReplaySideState(mode),
    black: positionSupport.emptyReplaySideState(mode),
  };
  let dropState: DropState | undefined = hasDrops(mode)
    ? positionSupport.emptyDropState
    : undefined;
  let turn: BattleshipSide = 'white';
  let winner: BattleshipSide | null = null;
  let lastMover: BattleshipSide | undefined;
  for (const action of actions) {
    if (winner !== null) return null;
    const mover = turn;
    const step = replayStep({ sides, dropState, turn: mover, action, mode });
    if (step === null) return null;
    if (mode !== 'classic') lastMover = mover;
    dropState = step.dropState;
    turn = step.nextTurn;
    winner = step.won ? mover : null;
  }
  const battle: BattleshipPosition = {
    actions: [...actions],
    shots: { white: sides.white.shots, black: sides.black.shots },
    turn,
    winner,
    ...positionSupport.buildReplaySuffix(mode, lastMover, sides, dropState),
  };
  return validateReveal(battle);
}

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
  return availablePowers(battle, battle.turn).includes(round);
}

function validateRound(prev: BattleshipPosition, action: string) {
  const parsed = parseRound(action);
  const anchor = parsed?.shots[0];
  if (!parsed || !anchor || !availableRound(prev, parsed.round)) return null;
  const prior = prev.shots[prev.turn];
  const { round, shots } = parsed;
  const blocked = blockedTargetCells(prior, prev.mode);
  const budget = salvoShotCount(
    prev,
    boardFor(prev.mode).cells.length - blocked.size
  );
  if (
    shots.some((shot) => blocked.has(shot.cell)) ||
    positionSupport.exceedsBudget(round, shots, budget)
  )
    return null;
  const expected = positionSupport.expectedCellsForRound(
    round,
    shots,
    anchor.cell,
    { blocked, mode: prev.mode }
  );
  const resolved = resolveVolley(prior, expected, parsed, boardFor(prev.mode));
  if (
    resolved === null ||
    (round === 'salvo' && !resolved.won && shots.length !== budget)
  )
    return null;
  return { ...resolved, parsed };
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
function prevDropState(prev: BattleshipPosition): DropState | undefined {
  return prev.drops && prev.inventory
    ? { drops: prev.drops, inventory: prev.inventory }
    : undefined;
}
function canStepAction(
  prev: BattleshipPosition,
  action: string,
  mode: BattleMode
): boolean {
  return (
    prev.winner === null &&
    action.length <= MAX_ACTION_LENGTH &&
    actionMode(action) === mode
  );
}
function stepBattleship(
  prev: BattleshipPosition,
  action: string
): BattleshipPosition | null {
  const mode = prev.mode ?? 'classic';
  if (!canStepAction(prev, action, mode)) return null;
  const result = validateRound(prev, action);
  if (!result || (action.includes('~') && !result.won)) return null;
  const { round, volley, hit, won, parsed } = result;
  const mover = prev.turn;
  const nextTurn = nextReplayTurn(mode, mover, { won, hit });
  const nextShots = { ...prev.shots, [mover]: volley };
  const drops = positionSupport.stepDropState({
    mode,
    prev: prevDropState(prev),
    mover,
    nextTurn,
    parsed,
    allShots: nextShots,
    won,
  });
  if (!drops.ok) return null;
  return validateReveal({
    ...prev,
    actions: [...prev.actions, action],
    shots: nextShots,
    turn: nextTurn,
    winner: won ? mover : null,
    ...positionSupport.updateInventory(prev, round),
    ...(drops.state === undefined ? {} : drops.state),
  });
}

export function advanceBattleshipPosition(
  prev: BattleshipPosition,
  action: string,
  nextPosition: string
): BattleshipPosition | null {
  const cached = positionSupport.readPositions.get(nextPosition);
  if (cached !== undefined) return cached;
  const next = stepBattleship(prev, action);
  return next === null
    ? null
    : positionSupport.cachePosition(nextPosition, next);
}

export function readBattleshipPosition(
  position: string
): BattleshipPosition | null {
  const known = positionSupport.readPositions.get(position);
  if (known !== undefined) return known;
  const mode = positionMode(position);
  if (!mode || position.length > MAX_ACTIONS * (MAX_ACTION_LENGTH + 1) + 32)
    return null;
  const prefix = positionPrefix(mode);
  const body = position.slice(prefix.length);
  if (body.startsWith(',')) return null;
  const split = position.lastIndexOf(',');
  const prev = positionSupport.readPositions.get(
    split === -1 ? prefix : position.slice(0, split)
  );
  const battle =
    body === ''
      ? positionSupport.emptyBattle(mode)
      : prev
        ? stepBattleship(prev, split === -1 ? body : position.slice(split + 1))
        : replayBattleship(body.split(','), mode);
  return battle === null
    ? null
    : positionSupport.cachePosition(position, battle);
}
export function decodeBattleshipPosition(position: string): BattleshipPosition {
  const battle = readBattleshipPosition(position);
  if (battle === null) throw new Error('Invalid Battleship position');
  return battle;
}
