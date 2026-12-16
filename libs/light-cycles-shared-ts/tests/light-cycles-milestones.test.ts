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
import { finishLightCyclesRound } from '@libs/light-cycles-shared-ts/light-cycles-round';
import { createLightCyclesStep } from '@libs/light-cycles-shared-ts/light-cycles-step';
import { present } from '@pkgs/assert-root-shared-ts/present';

const config = lightCyclesConfig();

test('Light Cycles Duel emits milestones on round win and match completion', () => {
  const duelSim = present(
    lightCyclesDuelShared.registration.simulation,
    'duel'
  );
  const duelMilestone = present(duelSim.milestone, 'milestone');
  const codec = lightCyclesPositionCodec(2);
  const start = lightCyclesStart(2, 2);
  const r0 = present(start.riders[0], 'white');
  const r1 = present(start.riders[1], 'black');
  const running = { ...start, phase: 'running' as const, phaseTick: 9 };
  const roundWon = finishLightCyclesRound({
    ...running,
    riders: [r0, { ...r1, alive: false }],
    crashes: [{ seat: 'black', x: r1.x, y: r1.y, cause: 'wall' }],
  });
  expect(roundWon.phase).toBe('round-over');
  expect(duelMilestone(codec.encode(running), codec.encode(roundWon))).toEqual({
    label: 'R1 · Comet (1–0)',
  });

  const matchWon = finishLightCyclesRound({
    ...roundWon,
    round: 2,
    phase: 'running',
    phaseTick: 9,
    riders: [r0, { ...r1, alive: false }],
    crashes: [{ seat: 'black', x: r1.x, y: r1.y, cause: 'trail' }],
  });
  expect(matchWon.phase).toBe('completed');
  expect(duelMilestone(codec.encode(roundWon), codec.encode(matchWon))).toEqual(
    { label: 'R2 · Comet (2–0)' }
  );
});

test('Light Cycles Trio and Quad emit milestones on rider crash and stay null on normal countdown ticks', () => {
  const trioSim = present(
    lightCyclesTrioShared.registration.simulation,
    'trio'
  );
  const trioMilestone = present(trioSim.milestone, 'trio milestone');
  const trioCodec = lightCyclesPositionCodec(3);
  const trioStart = {
    ...lightCyclesStart(3, 2),
    phase: 'running' as const,
    phaseTick: 9,
  };
  const red = present(
    trioStart.riders.find((r) => r.seat === 'red'),
    'red'
  );
  const trioCrash = {
    ...trioStart,
    riders: trioStart.riders.map((r) =>
      r.seat === 'red' ? { ...r, alive: false } : r
    ),
    crashes: [
      { seat: 'red' as const, x: red.x, y: red.y, cause: 'wall' as const },
    ],
  };
  expect(
    trioMilestone(trioCodec.encode(trioStart), trioCodec.encode(trioCrash))
  ).toEqual({ label: 'R1 · Nova out' });

  const quadSim = present(
    lightCyclesQuadShared.registration.simulation,
    'quad'
  );
  const quadCodec = lightCyclesPositionCodec(4);
  const quadStart = lightCyclesStart(4, 1);
  const step = createLightCyclesStep(config);
  const nextTick = step(
    { ...quadStart, phase: 'countdown', phaseTick: 0 },
    [],
    {
      tick: 1,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: 0,
      random: () => 0.5,
    }
  );
  expect(
    quadSim.milestone?.(quadCodec.encode(quadStart), quadCodec.encode(nextTick))
  ).toBeNull();
});
