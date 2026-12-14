import { expect, test } from 'bun:test';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@libs/light-cycles-shared-ts/light-cycles-position';
import {
  finishLightCyclesRound,
  startNextLightCyclesRound,
} from '@libs/light-cycles-shared-ts/light-cycles-round';
import { lightCyclesCoachTip } from '../src/light-cycles-coach';

test('personalize crash advice, credit the survivor, and reset on the next countdown', () => {
  const codec = lightCyclesPositionCodec(4);
  const game = lightCyclesStart(4, 3);
  const causes = ['contested', 'contested', 'trail'] as const;
  const over = finishLightCyclesRound({
    ...game,
    phase: 'running',
    riders: game.riders.map((rider) => ({
      ...rider,
      alive: rider.seat === 'blue',
    })),
    crashes: game.riders.flatMap(({ seat, x, y }, i) => {
      const cause = causes[i];
      return cause ? [{ seat, x, y, cause }] : [];
    }),
  });
  const position = codec.encode(over);
  expect(lightCyclesCoachTip(position, 'white')?.topic).toBe('cycleClash');
  expect(lightCyclesCoachTip(position, 'red')?.topic).toBe('cycleTrail');
  expect(lightCyclesCoachTip(position, 'blue')?.topic).toBe('cycleRound');
  const next = codec.encode(startNextLightCyclesRound(over, game));
  expect(lightCyclesCoachTip(next, 'blue')?.topic).toBe('cycleSpace');
  expect(lightCyclesCoachTip(next, 'blue')?.message).toContain('4 trails');
});
