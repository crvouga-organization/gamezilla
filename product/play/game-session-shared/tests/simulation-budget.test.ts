import { expect, test } from 'bun:test';
import {
  simulationFrameMeasures,
  simulationReplicaMeasures,
} from '../src/simulation-telemetry';

test.each([60, 90, 120])(
  'a sustained %i Hz session uses strict frame and presentation budgets',
  (hz) => {
    const measure = simulationFrameMeasures('room');
    const gap = 1000 / hz;
    expect(measure.inspect().workP95Under2).toBeNull();
    for (let i = 0; i < 1200; i++) {
      measure(i === 500 ? 2 * gap : gap, i < 12 ? 4 : i < 60 ? 2 : 1.99);
    }
    expect(measure.inspect()).toEqual({
      count: 1200,
      measured: 1200,
      lost: 1,
      stalls: 0,
      workP95Under2: true,
      workP99Under4: true,
      droppedUnderOnePerThousand: true,
    });
    measure(2 * gap, 50);
    expect(measure.inspect()).toMatchObject({
      lost: 2,
      stalls: 1,
      workP95Under2: false,
      workP99Under4: false,
      droppedUnderOnePerThousand: false,
    });
  }
);

test('a missing duration cannot improve percentiles and exactly one missed refresh per thousand fails', () => {
  const measure = simulationFrameMeasures('local');
  measure(Number.NaN, 1);
  for (let i = 0; i < 998; i++) measure(1000 / 60);
  measure(1000 / 30, 3);
  expect(measure.inspect()).toMatchObject({
    count: 999,
    measured: 1,
    lost: 1,
    workP95Under2: false,
    droppedUnderOnePerThousand: false,
  });
});

test('control to presented position has an independent p95 budget', () => {
  const measure = simulationReplicaMeasures('matched');
  function input(inputRenderMs: readonly number[]) {
    measure({
      snapshotAgeMs: 0,
      presentationDelayMs: null,
      arrivalIntervalMs: null,
      playbackSnaps: 0,
      resyncs: 0,
      inputRenderMs,
      pendingInputs: 0,
      reconciled: false,
      acknowledgmentMs: [],
      predictionErrors: [],
    });
  }
  input([]);
  expect(measure.inspect().inputP95Under25).toBeNull();
  input([25, ...Array.from({ length: 19 }, () => 24.9)]);
  expect(measure.inspect()).toEqual({
    inputs: 20,
    lateInputs: 1,
    inputP95Under25: true,
  });
  input([25]);
  expect(measure.inspect().inputP95Under25).toBe(false);
});
