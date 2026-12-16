import { expect, test } from 'bun:test';
import {
  QUORIDOR_STATES_PER_SWEEP,
  quoridorJourneys,
  quoridorSweeps,
} from './storybook/quoridor-overhaul/sweeps';

// regression: quoridor-nightly-sweep-timeout
test('every Quoridor state is swept, in parts short enough to finish in time', () => {
  const sweeps = quoridorSweeps();
  const runs = Map.groupBy(
    sweeps,
    ({ variant, width, repeat }) => `${variant} ${width} ${repeat}`
  );
  expect(runs.size).toBe(10);
  for (const parts of runs.values()) {
    const variant = parts[0]?.variant ?? 'classic';
    expect(parts.flatMap((part) => part.journeys)).toEqual([
      ...quoridorJourneys(variant),
    ]);
  }
  for (const { journeys } of sweeps)
    expect(journeys.length).toBeLessThanOrEqual(QUORIDOR_STATES_PER_SWEEP);
  expect(new Set(sweeps.map((sweep) => sweep.title)).size).toBe(sweeps.length);
});

test('every sweep stays in the journey release parts', () => {
  for (const { title } of quoridorSweeps())
    expect(title).toMatch(
      /storybook integration: quoridor overhaul (classic|hill) /
    );
});
