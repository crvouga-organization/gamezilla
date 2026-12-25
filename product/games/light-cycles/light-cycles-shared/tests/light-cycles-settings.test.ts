import { expect, test } from 'bun:test';
import { lightCyclesConfig } from '@libs/light-cycles-shared-ts/light-cycles-config';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@libs/light-cycles-shared-ts/light-cycles-game';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@libs/light-cycles-shared-ts/light-cycles-position';
import type { LightCyclesState } from '@libs/light-cycles-shared-ts/light-cycles-state';
import { createLightCyclesStep } from '@libs/light-cycles-shared-ts/light-cycles-step';
import { present } from '@pkgs/assert-root-shared-ts/present';

const step = createLightCyclesStep(lightCyclesConfig());
function advance(state: LightCyclesState, ticks: number) {
  let next = state;
  for (let tick = 1; tick <= ticks; tick++)
    next = step(next, [], {
      tick,
      deltaMs: 1000 / 30,
      elapsedMs: (tick * 1000) / 30,
      random: () => 0,
    });
  return next;
}
test('each lobby preserves pace, dimensions, course and decaying trails through restart', () => {
  for (const { registration } of [
    lightCyclesDuelShared,
    lightCyclesTrioShared,
    lightCyclesQuadShared,
  ]) {
    const rules = registration.rules;
    const options = present(rules.configuration, 'options');
    for (const size of ['compact', 'grand', 'standard-size']) {
      let position = rules.initial();
      for (const choice of [size, 'hyper', 'finite', 'torus', 'tour', '6'])
        position = present(options.apply(position, choice), 'position');
      expect(options.restart(position)).toBe(position);
      expect(
        present(registration.simulation, 'simulation').codec.decode(position)
      ).toMatchObject({
        width: size === 'compact' ? 28 : size === 'grand' ? 52 : 40,
        trailLimit: 24,
        targetScore: 6,
        speed: 'hyper',
        arena: 'tour',
        torus: true,
      });
    }
  }
});
test('each pace moves on its own tick and evicts exactly the oldest cell after 24 steps', () => {
  const codec = lightCyclesPositionCodec(2);
  for (const [speed, ticks] of [
    ['chill', 4],
    [undefined, 3],
    ['hyper', 2],
  ] as const) {
    const start: LightCyclesState = {
      ...lightCyclesStart(2, 3, { trailLimit: 24 }),
      phase: 'running',
      speed,
      torus: true,
    };
    expect(advance(start, ticks - 1).trails).toBe(start.trails);
    const moved = advance(start, 24 * ticks);
    expect(moved.tails?.[0]).toHaveLength(24);
    expect(moved.trails[6 * 40 + 9]).toBe('.');
    const encoded = codec.encode(moved);
    expect(codec.decode(encoded)).toEqual(moved);
    expect(codec.decode(encoded.replace(/;[0-9]+,/, ';99999,'))).toBeNull();
    expect(advance(moved, 2400 - 24 * ticks).round).toBeGreaterThan(1);
  }
});
