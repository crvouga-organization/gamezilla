import { expect, test } from 'bun:test';
import { lightCyclesBotInput } from '@product/light-cycles-shared/light-cycles-bot';
import {
  LIGHT_CYCLES_RIDERS,
  LIGHT_CYCLES_SEATS,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  initialLightCyclesState,
  type LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';
import {
  createLightCyclesInterpolation,
  createLightCyclesStep,
  lightCyclesGlide,
} from '@product/light-cycles-shared/light-cycles-step';
import { trailRiders } from '@platform/game-board-ui-client/race';

const config = lightCyclesConfig();
const step = createLightCyclesStep(config);
const bot = lightCyclesBotInput(config);
const interpolate = createLightCyclesInterpolation(config);

function race(seats: (typeof LIGHT_CYCLES_SEATS)[2 | 3 | 4], ticks: number) {
  let state = initialLightCyclesState(config, seats);
  const states = [state];
  for (let tick = 1; tick <= ticks; tick++) {
    const context = {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: (tick * 1000) / config.tickRate,
      random: () => 0.5,
    };
    state = step(
      state,
      state.seats.map((seat) => ({
        playerId: seat,
        sequence: tick,
        tick,
        value: bot(state, seat, 'medium', context),
      })),
      context
    );
    states.push(state);
  }
  return states;
}

function drawnHeads(state: LightCyclesState) {
  const shown = {
    ...state,
    glide: lightCyclesGlide(state, config.movementTicks),
  };
  return trailRiders(shown, [], LIGHT_CYCLES_RIDERS, false).map((rider) => ({
    key: `${state.round}:${rider.index}`,
    alive: rider.alive,
    x: rider.drawn?.x ?? rider.x,
    y: rider.drawn?.y ?? rider.y,
  }));
}

function framesOf(
  states: readonly LightCyclesState[],
  framesPerTick: number
): LightCyclesState[] {
  return states.flatMap((current, index) => {
    const previous = states[index - 1];
    if (previous === undefined) return [current];
    return Array.from({ length: framesPerTick }, (_, frame) =>
      interpolate(previous, current, (frame + 1) / framesPerTick)
    );
  });
}

test.each([
  [2, 60],
  [4, 60],
  [2, 120],
  [4, 120],
] as const)(
  'with %i riders at %i frames a second every head glides, never hops a cell',
  (count, framesPerSecond) => {
    const framesPerTick = framesPerSecond / config.tickRate;
    const frames = framesOf(
      race(LIGHT_CYCLES_SEATS[count], 900),
      framesPerTick
    );
    const fastest = 1 / config.movementTicks / framesPerTick;
    let worst = 0;
    let moving = 0;
    for (const [index, frame] of frames.entries()) {
      const before = frames[index - 1];
      if (before === undefined || frame.phase !== 'running') continue;
      const heads = new Map(drawnHeads(before).map((head) => [head.key, head]));
      for (const head of drawnHeads(frame)) {
        const was = heads.get(head.key);
        if (was === undefined || !was.alive || !head.alive) continue;
        const travelled = Math.abs(head.x - was.x) + Math.abs(head.y - was.y);
        worst = Math.max(worst, travelled);
        if (travelled > 0) moving += 1;
      }
    }
    expect(moving).toBeGreaterThan(200);
    expect(worst).toBeLessThanOrEqual(fastest * 1.001);
  }
);
