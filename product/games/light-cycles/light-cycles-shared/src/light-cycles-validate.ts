import { present } from '@platform/assert-shared/present';
import { driveSchema } from './light-cycles-arcade';
import {
  type LightCyclesConfig,
  type LightCyclesRiderCount,
  type LightCyclesSeat,
  lightCyclesSeatLayout,
} from './light-cycles-config';
import { stormSnapshot, validCourse } from './light-cycles-course';
import { isReversal } from './light-cycles-heading';
import { lightCyclesLeader, reachedTarget } from './light-cycles-round';
import {
  type LightCyclesRider,
  type LightCyclesState,
  lightCyclesRoundStart,
  trailMark,
} from './light-cycles-state';

function count(value: number, minimum: number, maximum: number): boolean {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

const INVALID_TRAIL_CELL = {
  2: /[^.01]/,
  3: /[^.012]/,
  4: /[^.0123]/,
} satisfies Record<LightCyclesRiderCount, RegExp>;

function matchesConfig(
  state: LightCyclesState,
  config: LightCyclesConfig
): boolean {
  return (
    state.width === config.width &&
    state.height === config.height &&
    state.targetScore === config.targetScore &&
    state.maxRounds === config.maxRounds &&
    count(state.round, 1, config.maxRounds)
  );
}

function validRiderSeats(
  state: LightCyclesState,
  seats: readonly LightCyclesSeat[]
): boolean {
  return (
    state.riders.length === seats.length &&
    state.riders.every((rider, index) => rider.seat === seats[index])
  );
}

function validShape(state: LightCyclesState, config: LightCyclesConfig) {
  const seats = lightCyclesSeatLayout(state.seats);
  if (seats === null) return false;
  return (
    matchesConfig(state, config) &&
    validRiderSeats(state, seats) &&
    state.scores.length === seats.length &&
    state.scores.every((score) =>
      count(score, 0, state.overtime ? config.maxRounds : config.targetScore)
    ) &&
    state.trails.length === config.width * config.height &&
    !INVALID_TRAIL_CELL[seats.length].test(state.trails)
  );
}

function validTurns(rider: LightCyclesRider, maxQueuedTurns: number): boolean {
  if (rider.turns.length > maxQueuedTurns) return false;
  if (!rider.alive && rider.turns.length > 0) return false;
  let previous = rider.heading;
  for (const turn of rider.turns) {
    if (turn === previous || isReversal(previous, turn)) return false;
    previous = turn;
  }
  return true;
}

function validRiders(state: LightCyclesState, config: LightCyclesConfig) {
  const cells = new Set<number>();
  for (const rider of state.riders) {
    if (!validDrive(state, rider)) return false;
    if (!count(rider.x, 0, state.width - 1)) return false;
    if (!count(rider.y, 0, state.height - 1)) return false;
    const index = rider.y * state.width + rider.x;
    if (state.trails[index] !== trailMark(rider.seat)) return false;
    if (rider.alive && cells.has(index)) return false;
    if (rider.alive) cells.add(index);
    if (!validTurns(rider, config.maxQueuedTurns)) return false;
  }
  return true;
}

function validCrashes(state: LightCyclesState): boolean {
  const seen = new Set<string>();
  for (const crash of state.crashes) {
    const rider = state.riders.find((item) => item.seat === crash.seat);
    if (rider === undefined || rider.alive || seen.has(crash.seat))
      return false;
    if (rider.x !== crash.x || rider.y !== crash.y) return false;
    if (state.phase === 'countdown' && crash.cause !== 'retired') return false;
    seen.add(crash.seat);
  }
  return state.riders.every((rider) => rider.alive || seen.has(rider.seat));
}

function validScores(state: LightCyclesState): boolean {
  const total = state.scores.reduce((sum, score) => sum + score, 0);
  const finished =
    state.phase === 'round-over' || state.phase === 'completed'
      ? state.round
      : state.round - 1;
  if (total > finished) return false;
  if (state.phase === 'completed') {
    if (!state.overtime || !state.roundWinner || state.roundWinner === 'draw')
      return true;
    const i = state.seats.indexOf(state.roundWinner);
    const score = state.scores[i] ?? 0;
    if (score === 0) return false;
    const before = { ...state, scores: state.scores.with(i, score - 1) };
    return !before.scores.some((_, index) => reachedTarget(before, index));
  }
  return !state.scores.some((_, index) => reachedTarget(state, index));
}

function validCountdown(state: LightCyclesState) {
  const start = lightCyclesRoundStart(
    state.seats,
    { width: state.width, height: state.height },
    state.round,
    state.trailLimit
  );
  return (
    state.trails === start.trails &&
    state.riders.every((rider, index) => {
      const spawn = present(start.riders[index], 'start.riders[index]');
      return (
        rider.x === spawn.x &&
        rider.y === spawn.y &&
        rider.heading === spawn.heading
      );
    })
  );
}

function validRoundWinner(state: LightCyclesState): boolean {
  const alive = state.riders.filter((rider) => rider.alive);
  if (alive.length > 1) return false;
  if (state.riders.some((rider) => rider.turns.length > 0)) return false;
  const winner =
    alive.length === 1 ? present(alive[0], 'alive[0]').seat : 'draw';
  return state.roundWinner === winner;
}

function validResult(state: LightCyclesState): boolean {
  const result = state.result;
  if (result === null) return false;
  if (result.reason === 'round limit')
    return (
      state.round === state.maxRounds &&
      !state.scores.some((_, index) => reachedTarget(state, index)) &&
      result.winner === lightCyclesLeader(state)
    );
  return (
    result.winner !== 'draw' &&
    result.winner === state.roundWinner &&
    reachedTarget(state, state.seats.indexOf(result.winner))
  );
}

function validPhase(state: LightCyclesState) {
  const playing = state.phase === 'countdown' || state.phase === 'running';
  if (playing) {
    if (state.result !== null) return false;
    if ((state.roundWinner === null) !== (state.round === 1)) return false;
    return state.phase === 'running' || validCountdown(state);
  }
  if (!validRoundWinner(state)) return false;
  if (state.phase === 'completed') return validResult(state);
  return state.result === null && state.round < state.maxRounds;
}

function validStorm(state: LightCyclesState): boolean {
  const storm = stormSnapshot(state);
  if (state.storm === undefined)
    return (
      !storm.active || state.phase !== 'running' || storm.expectedInset === 0
    );
  if (!storm.active || state.phase === 'countdown') return false;
  if (!count(state.storm, 1, storm.maxInset)) return false;
  return state.phase !== 'running' || state.storm === storm.expectedInset;
}

function validRiderTail(
  state: LightCyclesState,
  history: readonly number[],
  index: number,
  limit: number
): boolean {
  if (history.length < 1 || history.length > limit) return false;
  const rider = present(state.riders[index], 'state.riders[index]');
  const mark = trailMark(rider.seat);
  const head = rider.y * state.width + rider.x;
  if (history.at(-1) !== head) return false;
  const seen = new Set<number>();
  for (const cell of history) {
    if (!count(cell, 0, state.trails.length - 1)) return false;
    if (seen.has(cell) || state.trails[cell] !== mark) return false;
    seen.add(cell);
  }
  return true;
}

function validTails(state: LightCyclesState): boolean {
  if (state.trailLimit === undefined) return state.tails === undefined;
  if (state.tails === undefined || state.tails.length !== state.seats.length)
    return false;
  let total = 0;
  for (let index = 0; index < state.tails.length; index++) {
    const history = present(state.tails[index], 'state.tails[index]');
    if (!validRiderTail(state, history, index, state.trailLimit)) return false;
    total += history.length;
  }
  let painted = 0;
  for (const cell of state.trails) if (cell !== '.') painted++;
  return total === painted;
}

export function validLightCyclesTick(
  state: LightCyclesState,
  config: LightCyclesConfig
): boolean {
  const { phaseTick, phase } = state;
  if (!count(phaseTick, 0, Number.MAX_SAFE_INTEGER) || !validStorm(state))
    return false;
  if (phase === 'countdown') return phaseTick < config.countdownTicks;
  if (phase === 'round-over') return phaseTick < config.roundOverTicks;
  return phase !== 'completed' || phaseTick === 0;
}

function validGlide({ glide }: LightCyclesState) {
  return glide === undefined || (glide >= 0 && glide <= 1);
}
export function isValidLightCyclesState(
  state: LightCyclesState,
  config: LightCyclesConfig
): boolean {
  return (
    validGlide(state) &&
    validShape(state, config) &&
    validCourse(state) &&
    validLightCyclesTick(state, config) &&
    validRiders(state, config) &&
    validTails(state) &&
    validCrashes(state) &&
    validScores(state) &&
    validPhase(state)
  );
}

function validDrive(state: LightCyclesState, rider: LightCyclesRider) {
  const d = rider.drive;
  if (!d) return true;
  if (!state.powers || !driveSchema.safeParse(d).success) return false;
  return (d.power === 'ghost' || d.power === 'overdrive') === d.duration > 0;
}
