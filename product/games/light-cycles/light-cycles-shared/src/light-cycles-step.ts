import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type {
  SimulationInput,
  SimulationStep,
} from '@platform/turn-game-shared/simulation';
import {
  arcadeEffects,
  finishDrive,
  initialDrive,
  jump,
  prepareDrive,
  resting,
} from './light-cycles-arcade';
import {
  type LightCyclesProposal,
  resolveMovement,
} from './light-cycles-collision';
import {
  type LightCyclesConfig,
  movementTicksFor,
} from './light-cycles-config';
import {
  speedPadHeading,
  stepDestination,
  stormSnapshot,
} from './light-cycles-course';
import { isReversal, stepCell } from './light-cycles-heading';
import type { LightCyclesInput } from './light-cycles-input';
import {
  finishLightCyclesRound,
  startNextLightCyclesRound,
} from './light-cycles-round';
import {
  EMPTY_CELL,
  type LightCyclesCrash,
  type LightCyclesRider,
  type LightCyclesState,
  patchTrails,
  plannedHeading,
  type TrailChange,
  trailMark,
} from './light-cycles-state';

function queueTurn(
  rider: LightCyclesRider,
  input: LightCyclesInput,
  maxQueuedTurns: number
): LightCyclesRider {
  const planned = plannedHeading(rider);
  if (input.heading === planned || isReversal(planned, input.heading))
    return rider;
  if (rider.turns.length >= maxQueuedTurns) return rider;
  return { ...rider, turns: [...rider.turns, input.heading] };
}

function command(
  state: LightCyclesState,
  rider: LightCyclesRider,
  input: LightCyclesInput,
  config: LightCyclesConfig
): LightCyclesRider {
  if (!input.drive) return queueTurn(rider, input, config.maxQueuedTurns);
  return state.powers
    ? {
        ...rider,
        drive: { ...(rider.drive ?? initialDrive), command: input.drive },
      }
    : rider;
}
function applyInputs(
  state: LightCyclesState,
  inputs: readonly SimulationInput<LightCyclesInput>[],
  config: LightCyclesConfig
): LightCyclesState {
  if (state.phase !== 'countdown' && state.phase !== 'running') return state;
  let riders = state.riders;
  for (const input of inputs) {
    if (input.value.round !== state.round) continue;
    const index = riders.findIndex((rider) => rider.seat === input.playerId);
    const rider = riders[index];
    if (rider === undefined || !rider.alive) continue;
    const queued = command(state, rider, input.value, config);
    if (queued !== rider) riders = riders.with(index, queued);
  }
  return riders === state.riders ? state : { ...state, riders };
}

function turned(rider: LightCyclesRider): LightCyclesRider {
  const [next, ...rest] = rider.turns;
  if (next === undefined) return rider;
  return {
    ...rider,
    heading: isReversal(rider.heading, next) ? rider.heading : next,
    turns: rest,
  };
}

function decayTrails(
  state: LightCyclesState,
  trails: string,
  outcomes: readonly {
    readonly seat: LightCyclesRider['seat'];
    readonly x: number;
    readonly y: number;
    readonly crash: string | null;
  }[]
): Pick<LightCyclesState, 'trails' | 'tails'> {
  const limit = state.trailLimit;
  const previous = state.tails;
  if (limit === undefined || previous === undefined) return { trails };
  const changes: TrailChange[] = [];
  const tails = previous.map((history, index) => {
    const seat = present(state.seats[index], 'state.seats[index]');
    const outcome = outcomes.find((item) => item.seat === seat);
    if (outcome === undefined || outcome.crash !== null) return history;
    const next = [...history, outcome.y * state.width + outcome.x];
    if (next.length > limit) {
      const oldest = next.shift();
      if (oldest !== undefined && trails[oldest] === trailMark(seat))
        changes.push({ at: oldest, mark: EMPTY_CELL });
    }
    return next;
  });
  return { trails: patchTrails(trails, changes), tails };
}

function applyMovementStep(
  state: LightCyclesState,
  steered: readonly LightCyclesRider[],
  proposals: readonly LightCyclesProposal[]
): LightCyclesState {
  if (proposals.length === 0) return { ...state, riders: steered };
  const { active, movement } = proposeMovement(state, steered, proposals);
  const crashes: LightCyclesCrash[] = [];
  const riders = active.map((rider, index) => {
    const outcome = movement.outcomes.find((item) => item.seat === rider.seat);
    if (outcome === undefined) return rider;
    if (outcome.crash === null) return { ...rider, x: outcome.x, y: outcome.y };
    crashes.push({
      seat: rider.seat,
      x: rider.x,
      y: rider.y,
      cause: outcome.crash,
    });
    return {
      ...present(state.riders[index], 'original rider'),
      alive: false,
      turns: [],
    };
  });
  const decayed = decayTrails(state, movement.trails, movement.outcomes);
  return arcadeEffects(
    { ...state, riders: active },
    {
      ...state,
      ...decayed,
      riders,
      crashes:
        crashes.length === 0 ? state.crashes : [...state.crashes, ...crashes],
    },
    movement.outcomes
  );
}

function surges(state: LightCyclesState, rider: LightCyclesRider) {
  return (
    speedPadHeading(state, rider) === rider.heading ||
    rider.drive?.command === 'boost' ||
    rider.drive?.power === 'overdrive'
  );
}
function moveRiders(state: LightCyclesState): LightCyclesState {
  const steered = state.riders.map((rider) =>
    rider.alive ? prepareDrive(state, turned(rider)) : rider
  );
  const proposals = steered
    .filter((rider) => rider.alive && !resting(rider))
    .map((rider): LightCyclesProposal => {
      const target = stepCell(rider, rider.heading);
      return {
        seat: rider.seat,
        x: target.x,
        y: target.y,
        heading: rider.heading,
      };
    });
  const stepped = applyMovementStep(state, steered, proposals);
  if (stepped.riders.filter((rider) => rider.alive).length <= 1) return stepped;
  const surgeProposals = stepped.riders
    .filter((rider) => rider.alive && !resting(rider) && surges(stepped, rider))
    .map((rider): LightCyclesProposal => {
      const target = stepCell(rider, rider.heading);
      return {
        seat: rider.seat,
        x: target.x,
        y: target.y,
        heading: rider.heading,
      };
    });
  return applyMovementStep(stepped, stepped.riders, surgeProposals);
}

function advanceCountdown(
  state: LightCyclesState,
  config: LightCyclesConfig
): LightCyclesState {
  const phaseTick = state.phaseTick + 1;
  return phaseTick >= config.countdownTicks
    ? { ...state, phase: 'running', phaseTick: 0 }
    : { ...state, phaseTick };
}

function advanceRunning(
  state: LightCyclesState,
  config: LightCyclesConfig
): LightCyclesState {
  const phaseTick = state.phaseTick + 1;
  const inset = stormSnapshot({ ...state, phaseTick }).expectedInset;
  const ticked: LightCyclesState = {
    ...state,
    phaseTick,
    ...(inset > 0 ? { storm: inset } : {}),
  };
  const cadence = movementTicksFor(state.speed, config.movementTicks);
  if (phaseTick % cadence !== 0) return ticked;
  return finishLightCyclesRound(finishDrive(moveRiders(ticked)));
}

function advanceRoundOver(
  state: LightCyclesState,
  config: LightCyclesConfig
): LightCyclesState {
  const phaseTick = state.phaseTick + 1;
  return phaseTick >= config.roundOverTicks
    ? startNextLightCyclesRound(state, config)
    : { ...state, phaseTick };
}

function settled(state: LightCyclesState): LightCyclesState {
  if (state.glide === undefined) return state;
  const { glide: _glide, ...rest } = state;
  return rest;
}

export function createLightCyclesStep(
  config: LightCyclesConfig
): SimulationStep<LightCyclesState, LightCyclesInput> {
  return (state, inputs) => {
    const commanded = applyInputs(settled(state), inputs, config);
    switch (commanded.phase) {
      case 'countdown':
        return advanceCountdown(commanded, config);
      case 'running':
        return advanceRunning(commanded, config);
      case 'round-over':
        return advanceRoundOver(commanded, config);
      case 'completed':
        return commanded;
    }
  };
}

type Moving = Pick<LightCyclesState, 'phase' | 'phaseTick' | 'glide'>;

export function lightCyclesTicksSinceMove(
  state: Moving,
  movementTicks: number
): number | null {
  assert.positiveInteger(
    movementTicks,
    'light cycles movementTicks must be a positive integer'
  );
  if (state.phase === 'running')
    return state.phaseTick >= movementTicks
      ? state.phaseTick % movementTicks
      : null;
  return state.phase === 'round-over' ? state.phaseTick : null;
}

export function lightCyclesGlide(
  state: Moving,
  movementTicks: number
): number | null {
  assert.positiveInteger(
    movementTicks,
    'light cycles movementTicks must be a positive integer'
  );
  if (state.glide !== undefined) return state.glide;
  const since = lightCyclesTicksSinceMove(state, movementTicks);
  return since === null ? null : Math.min(1, since / movementTicks);
}

function gliding(
  state: LightCyclesState,
  ticks: number,
  movementTicks: number
): LightCyclesState {
  assert.positiveInteger(
    movementTicks,
    'light cycles movementTicks must be a positive integer'
  );
  return { ...state, glide: Math.max(0, Math.min(1, ticks / movementTicks)) };
}

export function createLightCyclesInterpolation(
  config: Pick<LightCyclesConfig, 'movementTicks'>
) {
  return (
    previous: LightCyclesState,
    current: LightCyclesState,
    fraction: number
  ): LightCyclesState => {
    const movementTicks = movementTicksFor(current.speed, config.movementTicks);
    const t = Math.max(0, Math.min(1, fraction));
    if (previous.round !== current.round) return t < 1 ? previous : current;
    const span =
      previous.phase === current.phase
        ? Math.max(1, current.phaseTick - previous.phaseTick)
        : 1;
    const elapsed = t * span;
    const since = lightCyclesTicksSinceMove(current, movementTicks);
    if (since !== null && since < span && elapsed >= span - since)
      return gliding(current, elapsed - (span - since), movementTicks);
    if (t >= 1) return current;
    const before = lightCyclesTicksSinceMove(previous, movementTicks);
    return before === null
      ? previous
      : gliding(previous, before + elapsed, movementTicks);
  };
}

function proposeMovement(
  state: LightCyclesState,
  steered: readonly LightCyclesRider[],
  proposals: readonly LightCyclesProposal[]
) {
  const active = steered.map((r): LightCyclesRider => {
    if (
      !r.drive ||
      !jump(state, r) ||
      !proposals.some((p) => p.seat === r.seat)
    )
      return r;
    return { ...r, drive: { ...r.drive, power: 'none' } };
  });
  const movement = resolveMovement(
    state,
    proposals.map((p) => {
      const r = present(
        steered.find((r) => r.seat === p.seat),
        'rider'
      );
      if (!jump(state, r)) return p;
      return {
        ...p,
        ...stepCell(stepDestination(state, r, r.heading), r.heading),
      };
    })
  );
  return { active, movement };
}
