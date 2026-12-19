import { present } from '@pkgs/assert-root-shared-ts/present';
import type { LightCyclesConfig, LightCyclesSeat } from './light-cycles-config';
import {
  type LightCyclesResult,
  type LightCyclesState,
  lightCyclesRoundStart,
} from './light-cycles-state';

export function lightCyclesLeader(
  state: Pick<LightCyclesState, 'seats' | 'scores'>
): LightCyclesSeat | 'draw' {
  const best = Math.max(...state.scores);
  const leaders = state.seats.filter(
    (_, index) => state.scores[index] === best
  );
  return leaders.length === 1 ? present(leaders[0], 'leaders[0]') : 'draw';
}

export function reachedTarget(state: LightCyclesState, index: number) {
  const score = state.scores[index] ?? 0;
  if (score < state.targetScore) return false;
  return (
    !state.overtime ||
    state.scores.every((other, i) => i === index || score - other >= 2)
  );
}

function matchResult(
  state: LightCyclesState,
  winner: LightCyclesSeat | 'draw'
): LightCyclesResult | null {
  if (winner !== 'draw') {
    if (reachedTarget(state, state.seats.indexOf(winner)))
      return { winner, reason: 'target score' };
  }
  if (state.round >= state.maxRounds)
    return { winner: lightCyclesLeader(state), reason: 'round limit' };
  return null;
}

export function finishLightCyclesRound(
  state: LightCyclesState
): LightCyclesState {
  const alive = state.riders.filter((rider) => rider.alive);
  if (alive.length > 1) return state;
  const winner =
    alive.length === 1 ? present(alive[0], 'alive[0]').seat : 'draw';
  const scored: LightCyclesState = {
    ...state,
    phaseTick: 0,
    riders: state.riders.map((rider) =>
      rider.turns.length === 0 ? rider : { ...rider, turns: [] }
    ),
    scores: state.scores.map((score, index) =>
      state.seats[index] === winner ? score + 1 : score
    ),
    roundWinner: winner,
  };
  const result = matchResult(scored, winner);
  return result === null
    ? { ...scored, phase: 'round-over' }
    : { ...scored, phase: 'completed', result };
}

export function startNextLightCyclesRound(
  state: LightCyclesState,
  _config: Pick<LightCyclesConfig, 'width' | 'height'>
): LightCyclesState {
  const round = state.round + 1;
  const { storm: _storm, ...base } = state;
  return {
    ...base,
    phase: 'countdown',
    phaseTick: 0,
    round,
    ...lightCyclesRoundStart(
      state.seats,
      { width: state.width, height: state.height },
      round,
      state.trailLimit
    ),
    crashes: [],
  };
}

export function retireLightCyclesRider(
  state: LightCyclesState,
  seat: string
): LightCyclesState {
  if (state.phase !== 'countdown' && state.phase !== 'running') return state;
  const index = state.riders.findIndex((rider) => rider.seat === seat);
  const rider = state.riders[index];
  if (rider === undefined || !rider.alive) return state;
  return {
    ...state,
    riders: state.riders.with(index, { ...rider, alive: false, turns: [] }),
    crashes: [
      ...state.crashes,
      { seat: rider.seat, x: rider.x, y: rider.y, cause: 'retired' },
    ],
  };
}
