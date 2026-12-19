import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  SimulationInput,
  SimulationStep,
} from '@pkgs/turn-game-shared-ts/simulation';
import {
  type LightCyclesProposal,
  resolveMovement,
} from './light-cycles-collision';
import type { LightCyclesConfig } from './light-cycles-config';
import { speedPadHeading, stormSnapshot } from './light-cycles-course';
import { isReversal, stepCell } from './light-cycles-heading';
import type { LightCyclesInput } from './light-cycles-input';
import {
  finishLightCyclesRound,
  startNextLightCyclesRound,
} from './light-cycles-round';
import {
  type LightCyclesCrash,
  type LightCyclesRider,
  type LightCyclesState,
  plannedHeading,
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
    const queued = queueTurn(rider, input.value, config.maxQueuedTurns);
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

function applyMovementStep(
  state: LightCyclesState,
  steered: readonly LightCyclesRider[],
  proposals: readonly LightCyclesProposal[]
): LightCyclesState {
  if (proposals.length === 0) return state;
  const movement = resolveMovement(state, proposals);
  const crashes: LightCyclesCrash[] = [];
  const riders = steered.map((rider, index) => {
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
      ...present(state.riders[index], 'state.riders[index]'),
      alive: false,
      turns: [],
    };
  });
  return {
    ...state,
    trails: movement.trails,
    riders,
    crashes:
      crashes.length === 0 ? state.crashes : [...state.crashes, ...crashes],
  };
}

function moveRiders(state: LightCyclesState): LightCyclesState {
  const steered = state.riders.map((rider) =>
    rider.alive ? turned(rider) : rider
  );
  const proposals = steered
    .filter((rider) => rider.alive)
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
    .filter(
      (rider) =>
        rider.alive && speedPadHeading(stepped, rider) === rider.heading
    )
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
  if (phaseTick % config.movementTicks !== 0) return ticked;
  return finishLightCyclesRound(moveRiders(ticked));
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
  if (state.glide !== undefined) return state.glide;
  const since = lightCyclesTicksSinceMove(state, movementTicks);
  return since === null ? null : Math.min(1, since / movementTicks);
}

function gliding(
  state: LightCyclesState,
  ticks: number,
  movementTicks: number
): LightCyclesState {
  return { ...state, glide: Math.max(0, Math.min(1, ticks / movementTicks)) };
}

export function createLightCyclesInterpolation(
  config: Pick<LightCyclesConfig, 'movementTicks'>
) {
  const movementTicks = config.movementTicks;
  return (
    previous: LightCyclesState,
    current: LightCyclesState,
    fraction: number
  ): LightCyclesState => {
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
