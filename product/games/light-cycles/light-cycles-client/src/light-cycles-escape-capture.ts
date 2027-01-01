import type { ConfirmedSimulationFrame } from '@product/game-menu-client/game-client';
import { courseOf } from '@product/light-cycles-shared/light-cycles-course';
import type { LightCyclesHeading } from '@product/light-cycles-shared/light-cycles-heading';
import { decodeLightCyclesPosition } from '@product/light-cycles-shared/light-cycles-position';
import {
  type LightCyclesCrash,
  type LightCyclesState,
  lightCyclesRider,
} from '@product/light-cycles-shared/light-cycles-state';
import { lightCyclesEscape } from './light-cycles-escape';

type Impact = {
  readonly frame: ConfirmedSimulationFrame;
  readonly round: number;
  readonly event: LightCyclesCrash;
  readonly terminal: boolean;
  readonly arena: string;
};

function observation(frame: ConfirmedSimulationFrame) {
  if (!Number.isSafeInteger(frame.tick) || frame.tick < 0) return null;
  const state = decodeLightCyclesPosition(frame.position);
  if (!state || state.glide !== undefined) return null;
  if (state.phase !== 'running' && state.phase !== 'completed') return null;
  if (frame.completed && state.phase !== 'completed') return null;
  const rider = lightCyclesRider(state, frame.side);
  return rider ? { state, rider } : null;
}

// An early crash stays in the log while the rest of the field plays on.
// Check the fixed rules too. Two courses can end with identical crash logs.
function arena(frame: ConfirmedSimulationFrame, state: LightCyclesState) {
  return JSON.stringify([
    frame.position.split(':', 1)[0],
    state.seats,
    state.width,
    state.height,
    state.targetScore,
    state.maxRounds,
    courseOf(state),
  ]);
}

function sameCrash(
  impact: Impact,
  frame: ConfirmedSimulationFrame,
  state: LightCyclesState
) {
  if (frame.tick < impact.frame.tick) return false;
  if (impact.terminal || frame.tick === impact.frame.tick)
    return frame.position === impact.frame.position;
  const event = state.crashes.find((crash) => crash.seat === frame.side);
  return (
    state.round === impact.round &&
    (state.phase !== 'completed' || arena(frame, state) === impact.arena) &&
    event?.cause === impact.event.cause &&
    event.x === impact.event.x &&
    event.y === impact.event.y
  );
}

// Keep only the last uncommitted decision and first confirmed collision.
// In Trio and Quad the other riders might continue for the rest of the round.
export function createLightCyclesEscapeCapture() {
  let before: ConfirmedSimulationFrame | undefined;
  let queued: LightCyclesHeading | undefined;
  let impact: Impact | undefined;
  function clear() {
    before = undefined;
    queued = undefined;
    impact = undefined;
    return null;
  }
  function finish(frame: ConfirmedSimulationFrame, state: LightCyclesState) {
    if (!before || before.side !== frame.side) return clear();
    const event = state.crashes.find((crash) => crash.seat === frame.side);
    if (!event || event.cause === 'retired') return clear();
    impact ??= {
      frame,
      event,
      round: state.round,
      terminal: state.phase === 'completed',
      arena: arena(frame, state),
    };
    if (!sameCrash(impact, frame, state)) return clear();
    if (!frame.completed) return null;
    const end = impact.frame;
    const review = lightCyclesEscape(
      frame.side,
      before.position,
      end.position,
      end.tick - before.tick
    );
    if (queued && queued !== review?.attempted) return clear();
    clear();
    return review && { review, position: frame.position };
  }
  return (frame: ConfirmedSimulationFrame | null) => {
    if (!frame) return clear();
    const seen = observation(frame);
    if (!seen) return clear();
    const { state, rider } = seen;
    if (!rider.alive) return finish(frame, state);
    if (state.phase !== 'running') return clear();
    const locked = rider.turns[0];
    if (locked) {
      if (impact || before?.side !== frame.side) return clear();
      queued = locked;
    } else {
      clear();
      before = frame;
    }
    return null;
  };
}
