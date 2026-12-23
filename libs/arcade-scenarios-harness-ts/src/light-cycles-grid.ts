import { chosen } from '@libs/game-scenarios-harness-ts/draws';
import type { LightCyclesState } from '@libs/light-cycles-shared-ts/light-cycles-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SimulationInput } from '@pkgs/turn-game-shared-ts/simulation';

const COUNTDOWN = 90;
const PAUSE = 60;
const KEPT_CELLS = 24;
const QUEUED_TURNS = 2;
const CLOSING_START = 60 * 30;
const CLOSING_STEP = 45;
const PACE = { chill: 4, standard: 3, hyper: 2 } as const;
const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

type Rider = {
  readonly seat: string;
  readonly x: number;
  readonly y: number;
  readonly heading: string;
  readonly alive: boolean;
  readonly turns: readonly string[];
};

export type Grid = {
  readonly phase: string;
  readonly round: number;
  readonly riders: readonly Rider[];
  readonly trails: string;
  readonly scores: readonly number[];
  readonly winner: string | null;
};

export function gridOf(state: LightCyclesState): Grid {
  return {
    phase: state.phase,
    round: state.round,
    riders: state.riders.map(({ seat, x, y, heading, alive, turns }) => ({
      seat,
      x,
      y,
      heading,
      alive,
      turns: [...turns],
    })),
    trails: state.trails,
    scores: [...state.scores],
    winner: state.result?.winner ?? null,
  };
}

export function isPlainCourse(state: LightCyclesState): boolean {
  return (
    state.powers === undefined &&
    state.circuit === undefined &&
    state.arena === undefined &&
    state.gates === undefined
  );
}

function stepOf(heading: string): readonly [number, number] {
  return present(STEPS[heading], 'a rider heads up, down, left or right');
}

function opposes(first: string, second: string): boolean {
  const [x, y] = stepOf(first);
  const [otherX, otherY] = stepOf(second);
  return x + otherX === 0 && y + otherY === 0;
}

type Steering = {
  readonly round?: unknown;
  readonly heading?: unknown;
  readonly drive?: unknown;
};

function isSteering(value: unknown): value is Steering {
  return typeof value === 'object' && value !== null;
}

function headingIn(value: unknown, round: number): string | null {
  return isSteering(value) &&
    value.round === round &&
    value.drive === undefined &&
    typeof value.heading === 'string'
    ? value.heading
    : null;
}

function steered(
  state: LightCyclesState,
  inputs: readonly SimulationInput<unknown>[]
): readonly Rider[] {
  const { riders } = gridOf(state);
  if (state.phase !== 'countdown' && state.phase !== 'running') return riders;
  return riders.map((rider) => {
    if (!rider.alive) return rider;
    const turns = [...rider.turns];
    for (const { playerId, value } of inputs) {
      const wanted = headingIn(value, state.round);
      const planned = turns.at(-1) ?? rider.heading;
      if (playerId !== rider.seat || wanted === null) continue;
      if (wanted === planned || opposes(wanted, planned)) continue;
      if (turns.length < QUEUED_TURNS) turns.push(wanted);
    }
    return { ...rider, turns };
  });
}

function placeOf(
  { width }: LightCyclesState,
  cell: number
): Pick<Rider, 'x' | 'y'> {
  assert.positive(width, 'a grid has columns');
  return { x: cell % width, y: Math.floor(cell / width) };
}

type Try = { readonly rider: Rider; readonly cell: number | null };

function closingInset(state: LightCyclesState): number {
  if (state.trailLimit === undefined || state.phase !== 'running') return 0;
  const tick = state.phaseTick + 1;
  if (tick < CLOSING_START) return 0;
  const limit = Math.ceil(Math.min(state.width, state.height) / 2);
  return Math.min(limit, Math.floor((tick - CLOSING_START) / CLOSING_STEP) + 1);
}

function destination(state: LightCyclesState, rider: Rider): number | null {
  const [right, down] = stepOf(rider.heading);
  const { width, height } = state;
  assert.positive(width, 'a grid has columns');
  assert.positive(height, 'a grid has rows');
  const rawX = rider.x + right;
  const rawY = rider.y + down;
  const x = state.torus ? (rawX + width) % width : rawX;
  const y = state.torus ? (rawY + height) % height : rawY;
  const inset = closingInset(state);
  return x < inset || y < inset || x >= width - inset || y >= height - inset
    ? null
    : y * width + x;
}

function drawn(
  state: LightCyclesState,
  moves: readonly (Try & { readonly crashed: boolean })[]
): string {
  const cells = [...state.trails];
  const limit = state.trailLimit ?? KEPT_CELLS;
  for (const [index, { rider, cell, crashed }] of moves.entries()) {
    if (cell === null || crashed) continue;
    const mark = String(index);
    const tail = state.tails?.[index];
    const oldest = tail?.[0];
    if (
      tail !== undefined &&
      oldest !== undefined &&
      tail.length >= limit &&
      cells[oldest] === mark
    )
      cells[oldest] = '.';
    if (rider.alive) cells[cell] = mark;
  }
  return cells.join('');
}

function finished(state: LightCyclesState, scores: readonly number[]): boolean {
  return scores.some(
    (score, index) =>
      score >= state.targetScore &&
      (!state.overtime ||
        scores.every((other, at) => at === index || score - other >= 2))
  );
}

function leader(state: LightCyclesState, scores: readonly number[]): string {
  const best = Math.max(...scores);
  const leaders = state.seats.filter((_, index) => scores[index] === best);
  return leaders.length === 1 ? String(leaders[0]) : 'draw';
}

function judged(state: LightCyclesState, grid: Grid): Grid {
  const riding = grid.riders.filter(({ alive }) => alive);
  if (riding.length > 1) return grid;
  const [last] = riding;
  const scores = grid.scores.map((score, index) =>
    last !== undefined && state.seats[index] === last.seat ? score + 1 : score
  );
  const won = last !== undefined && finished(state, scores);
  const over = won || state.round >= state.maxRounds;
  return {
    ...grid,
    scores,
    riders: grid.riders.map((rider) => ({ ...rider, turns: [] })),
    phase: over ? 'completed' : 'round-over',
    winner: won ? (last?.seat ?? null) : over ? leader(state, scores) : null,
  };
}

function ridden(state: LightCyclesState, riders: readonly Rider[]): Grid {
  const tries = riders.map((rider): Try => {
    if (!rider.alive) return { rider, cell: null };
    const [heading = rider.heading, ...turns] = rider.turns;
    const turned = { ...rider, heading, turns };
    return { rider: turned, cell: destination(state, turned) };
  });
  const moves = tries.map((attempt, index) => {
    const { rider, cell } = attempt;
    const meets = tries.some(
      (other, at) => at !== index && cell !== null && other.cell === cell
    );
    const crashed =
      rider.alive && (cell === null || meets || state.trails[cell] !== '.');
    return { ...attempt, crashed };
  });
  return judged(state, {
    ...gridOf(state),
    trails: drawn(state, moves),
    riders: moves.map(({ rider, cell, crashed }, index) => {
      const before = present(riders[index], 'a rider before the step');
      if (crashed) return { ...before, alive: false, turns: [] };
      return cell === null
        ? rider
        : {
            ...rider,
            ...placeOf(state, cell),
          };
    }),
  });
}

function startingRiders(
  state: Pick<LightCyclesState, 'width' | 'height' | 'seats'>,
  round: number
): readonly Rider[] {
  const x = Math.floor(state.width / 4) - 1;
  const y = Math.floor(state.height / 4) - 1;
  const farX = state.width - 1 - x;
  const farY = state.height - 1 - y;
  const starts = [
    { x, y, heading: 'right' },
    { x: farX, y: farY, heading: 'left' },
    { x: farX, y, heading: 'down' },
    { x, y: farY, heading: 'up' },
  ].slice(0, state.seats.length);
  return state.seats.map((seat, index) => ({
    seat,
    ...chosen(starts, index + round - 1),
    alive: true,
    turns: [],
  }));
}

function nextRound(state: LightCyclesState): Grid {
  const round = state.round + 1;
  const riders = startingRiders(state, round);
  const cells = [...'.'.repeat(state.width * state.height)];
  for (const [index, { x, y }] of riders.entries())
    cells[y * state.width + x] = String(index);
  return {
    ...gridOf(state),
    phase: 'countdown',
    round,
    riders,
    trails: cells.join(''),
  };
}

export function isStep({ phase, phaseTick, speed }: LightCyclesState): boolean {
  return (
    phase === 'running' && (phaseTick + 1) % PACE[speed ?? 'standard'] === 0
  );
}

export function afterOneTick(
  state: LightCyclesState,
  inputs: readonly SimulationInput<unknown>[]
): Grid {
  const riders = steered(state, inputs);
  const grid = { ...gridOf(state), riders };
  const ticks = state.phaseTick + 1;
  if (state.phase === 'countdown')
    return ticks >= COUNTDOWN ? { ...grid, phase: 'running' } : grid;
  if (state.phase === 'round-over')
    return ticks >= PAUSE ? nextRound(state) : grid;
  return isStep(state) ? ridden(state, riders) : grid;
}
