import { present } from '@pkgs/assert-root-shared-ts/present';
import { boardFor } from './battleship-board';
import { drawIndex, type Fleet, parseFleet, shipAt } from './battleship-fleet';
import {
  type BattleMode,
  isPower,
  keepsTurn,
  POWERS,
  type Power,
  type Round,
} from './battleship-rounds';
import {
  fleetHasTouchingShips,
  isNoTouch,
  radarContacts,
} from './battleship-spacing';
import { blockedTargetCells, positionSupport } from './position-helpers';
import {
  type BattleshipPosition,
  type BattleshipSide,
  otherSide,
  parseRound,
  type Shot,
} from './shot-codec';

function pack(fleet: Fleet) {
  return fleet.map((ship) => ship.bow + ship.orientation).join('.');
}

function unpack(code: string, mode?: string) {
  const board = boardFor(mode);
  const places = code.split('.');
  if (places.length !== board.ships.length) return null;
  return parseFleet(
    'fleet:' +
      board.ships.map(({ id }, i) => `${id}@${places[i] ?? ''}`).join(';'),
    board
  );
}

export function revealOnVictory(
  action: string,
  battle: BattleshipPosition,
  setups: { white: string; black: string }
) {
  if (!battle.winner) return action;
  const white = parseFleet(setups.white, boardFor(battle.mode));
  const black = parseFleet(setups.black, boardFor(battle.mode));
  return white && black
    ? action + '~' + pack(white) + '~' + pack(black)
    : action;
}

function agrees(fleet: Fleet, shots: readonly Shot[]) {
  if (
    shots.some(
      (shot) =>
        shot.contacts !== undefined &&
        radarContacts(fleet, shot.cell) !== shot.contacts
    )
  )
    return false;
  return matchesOutcomes(fleet, shots);
}
function matchesOutcomes(fleet: Fleet, shots: readonly Shot[]) {
  const hits = new Set<string>();
  for (const shot of shots) {
    const ship = shipAt(fleet, shot.cell);
    if (!ship) {
      if (shot.outcome !== 'miss') return false;
      continue;
    }
    hits.add(shot.cell);
    const sunk = ship.cells.every((cell) => hits.has(cell));
    if (shot.outcome !== (sunk ? 'sunk' : 'hit')) return false;
    if (sunk && shot.ship !== ship.ship) return false;
    if (shot.cells && shot.cells.join('+') !== ship.cells.join('+'))
      return false;
  }
  return true;
}

export function revealedFleets(battle: BattleshipPosition) {
  if (!battle.winner) return null;
  const parts = battle.actions.at(-1)?.split('~');
  if (parts?.length !== 3) return null;
  const white = unpack(parts[1] ?? '', battle.mode);
  const black = unpack(parts[2] ?? '', battle.mode);
  if (!white || !black) return null;
  return validateFleets(battle, white, black);
}
function validateFleets(
  battle: BattleshipPosition,
  white: Fleet,
  black: Fleet
) {
  if (
    isNoTouch(battle.mode) &&
    (fleetHasTouchingShips(white) || fleetHasTouchingShips(black))
  )
    return null;
  return agrees(white, battle.shots.black) && agrees(black, battle.shots.white)
    ? { white, black }
    : null;
}

export function validateReveal(battle: BattleshipPosition) {
  return !battle.actions.at(-1)?.includes('~') ||
    revealedFleets(battle) !== null
    ? battle
    : null;
}

const DROP_COOLDOWN_TURNS = 1;
const DROP_PITY_TURNS = 4;
const DROP_SPAWN_CHANCE = 0.4;

function seededDropRandom(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  state >>>= 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type TimingState = {
  readonly active: Record<BattleshipSide, string | null>;
  readonly shots: Record<BattleshipSide, Shot[]>;
  readonly everSpawned: Record<BattleshipSide, boolean>;
  readonly dryTurns: Record<BattleshipSide, number>;
  turn: BattleshipSide;
};

function recordTimingAction(
  state: TimingState,
  action: string,
  mode: BattleMode
): void {
  const parsed = parseRound(action);
  if (!parsed) return;
  const mover: BattleshipSide = state.turn;
  const current = state.active[mover];
  state.shots[mover].push(...parsed.shots);
  const ended =
    parsed.earned !== undefined ||
    (current !== null &&
      blockedTargetCells(state.shots[mover], mode).has(current));
  if (ended) {
    state.active[mover] = null;
    state.dryTurns[mover] = 0;
  } else if (current === null) {
    state.dryTurns[mover] += 1;
  }
  const hit = parsed.shots.some((shot) => shot.outcome !== 'miss');
  const next: BattleshipSide =
    keepsTurn(mode) && hit ? mover : otherSide(mover);
  if (parsed.spawn !== undefined) {
    state.active[next] = parsed.spawn;
    state.everSpawned[next] = true;
    state.dryTurns[next] = 0;
  }
  state.turn = next;
}

function sideDropTiming(
  battle: BattleshipPosition,
  currentMover: BattleshipSide,
  moverDropEnded: boolean
) {
  const mode = battle.mode ?? 'classic';
  const state: TimingState = {
    active: { white: null, black: null },
    shots: { white: [], black: [] },
    everSpawned: { white: false, black: false },
    dryTurns: { white: 0, black: 0 },
    turn: 'white',
  };
  for (const action of battle.actions) recordTimingAction(state, action, mode);
  if (moverDropEnded) state.dryTurns[currentMover] = 0;
  else if (state.active[currentMover] === null)
    state.dryTurns[currentMover] += 1;
  return {
    white: {
      everSpawned: state.everSpawned.white,
      dryTurns: state.dryTurns.white,
    },
    black: {
      everSpawned: state.everSpawned.black,
      dryTurns: state.dryTurns.black,
    },
  };
}

function shouldSpawnDrop(
  timing: { readonly everSpawned: boolean; readonly dryTurns: number },
  random: () => number
): boolean {
  if (!timing.everSpawned) return true;
  if (timing.dryTurns < DROP_COOLDOWN_TURNS) return false;
  if (timing.dryTurns >= DROP_PITY_TURNS) return true;
  return random() < DROP_SPAWN_CHANCE;
}

function pickEarnedPower(
  collected: boolean,
  afterSpend: readonly Power[],
  random: () => number
): Power | undefined {
  if (!collected) return undefined;
  const candidates = POWERS.filter((power) => !afterSpend.includes(power));
  return candidates.length === 0
    ? undefined
    : present(candidates[drawIndex(random, candidates.length)], 'earned power');
}

function pickSpawnCell(args: {
  readonly battle: BattleshipPosition;
  readonly mode: BattleMode;
  readonly mover: BattleshipSide;
  readonly nextTurn: BattleshipSide;
  readonly moverDropEnded: boolean;
  readonly allShots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
  readonly random: () => number;
}): string | undefined {
  const { battle, mode, mover, nextTurn, moverDropEnded, allShots, random } =
    args;
  const timing = sideDropTiming(battle, mover, moverDropEnded)[nextTurn];
  const blocked = blockedTargetCells(allShots[nextTurn], mode);
  const open = boardFor(mode).cells.filter((cell) => !blocked.has(cell));
  if (open.length === 0 || !shouldSpawnDrop(timing, random)) return undefined;
  return present(open[drawIndex(random, open.length)], 'spawn cell');
}

function nextDropAfterShots(
  currentDrop: string | null,
  collected: boolean,
  shots: readonly Shot[],
  mode: BattleMode
): string | null {
  if (collected || currentDrop === null) return null;
  return blockedTargetCells(shots, mode).has(currentDrop) ? null : currentDrop;
}

function nextInventoryAfterRound(
  inventory: readonly Power[],
  round: Round,
  earned: Power | undefined
): readonly Power[] {
  const afterSpend = isPower(round)
    ? inventory.filter((power) => power !== round)
    : inventory;
  return earned === undefined ? afterSpend : [...afterSpend, earned];
}

function formatDropSuffix(
  earned: Power | undefined,
  spawn: string | undefined
): string {
  return (
    (earned === undefined ? '' : `*${earned}`) +
    (spawn === undefined ? '' : `?${spawn}`)
  );
}

function maybeSpawnDrop(args: {
  readonly battle: BattleshipPosition;
  readonly mode: BattleMode;
  readonly mover: BattleshipSide;
  readonly nextTurn: BattleshipSide;
  readonly won: boolean;
  readonly currentDrop: string | null;
  readonly surviving: string | null;
  readonly nextDrops: Readonly<Record<BattleshipSide, string | null>>;
  readonly nextInv: Readonly<Record<BattleshipSide, readonly Power[]>>;
  readonly allShots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
  readonly random: () => number;
}): string | undefined {
  if (
    args.won ||
    args.nextDrops[args.nextTurn] !== null ||
    args.nextInv[args.nextTurn].length >= POWERS.length
  )
    return undefined;
  return pickSpawnCell({
    battle: args.battle,
    mode: args.mode,
    mover: args.mover,
    nextTurn: args.nextTurn,
    moverDropEnded: args.currentDrop !== null && args.surviving === null,
    allShots: args.allShots,
    random: args.random,
  });
}

export function resolveDropOutcome(args: {
  readonly battle: BattleshipPosition;
  readonly mode: BattleMode;
  readonly round: Round;
  readonly shots: readonly Shot[];
  readonly won: boolean;
  readonly hit: boolean;
  readonly seed: string;
  readonly random?: () => number;
}): string {
  const { battle, mode, round, shots, won, hit, seed } = args;
  const random = args.random ?? seededDropRandom(seed);
  const mover = battle.turn;
  const prevDrops = battle.drops ?? positionSupport.emptyDropState.drops;
  const prevInv = battle.inventory ?? positionSupport.emptyDropState.inventory;
  const currentDrop = prevDrops[mover];
  const collected =
    currentDrop !== null && shots.some((shot) => shot.cell === currentDrop);
  const afterSpend = nextInventoryAfterRound(prevInv[mover], round, undefined);
  const earned = pickEarnedPower(collected, afterSpend, random);
  const allShots = {
    ...battle.shots,
    [mover]: [...battle.shots[mover], ...shots],
  };
  const surviving = nextDropAfterShots(
    currentDrop,
    collected,
    allShots[mover],
    mode
  );
  const nextDrops = { ...prevDrops, [mover]: surviving };
  const nextInv = {
    ...prevInv,
    [mover]: nextInventoryAfterRound(prevInv[mover], round, earned),
  };
  const nextTurn = keepsTurn(mode) && hit && !won ? mover : otherSide(mover);
  const spawn = maybeSpawnDrop({
    battle,
    mode,
    mover,
    nextTurn,
    won,
    currentDrop,
    surviving,
    nextDrops,
    nextInv,
    allShots,
    random,
  });
  return formatDropSuffix(earned, spawn);
}
