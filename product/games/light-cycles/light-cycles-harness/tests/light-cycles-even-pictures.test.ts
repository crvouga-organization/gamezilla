import { expect, test } from 'bun:test';
import {
  lightCyclesFrameSystem,
  measureLightCyclesFrames,
} from '@product/light-cycles-harness/light-cycles-frame-probe';
import { LIGHT_CYCLES_FRAME_PROFILES } from '@product/light-cycles-harness/light-cycles-frame-profiles';

const DISPLAYS_HZ = [59.94, 60, 90, 120, 144] as const;
const ONE_REFRESH_MS = 1000 / 60;
const SEED = 4;

// regression: riders-entered-cells-a-refresh-early-or-late
test.each(DISPLAYS_HZ)(
  'every rider enters every cell on time at %p refreshes per second',
  async (displayHz) => {
    for (const profile of Object.values(LIGHT_CYCLES_FRAME_PROFILES)) {
      const args = { ...profile, displayHz };
      await using run = await lightCyclesFrameSystem.run({ seed: SEED, args });
      const { errors, evidence, leapRatio } = await run.read(
        measureLightCyclesFrames
      );
      expect({ errors, leapRatio }).toEqual({ errors: 0, leapRatio: 0 });
      expect(evidence.length).toBeGreaterThan(100);
      expect(evidence.filter(({ value }) => value >= ONE_REFRESH_MS)).toEqual(
        []
      );
    }
  }
);
