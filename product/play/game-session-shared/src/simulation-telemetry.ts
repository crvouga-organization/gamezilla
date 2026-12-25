import { frameCadence } from '@platform/clock-shared/frame-cadence';
import { recordExperience } from '@platform/observability-shared/experience-metrics';
import { createMetric } from '@platform/observability-shared/metric-contract';
import type { SimulationReplicaSample } from '@product/game-simulation-shared/simulation-replica';

const dimensions = { 'game.mode': ['room', 'matched', 'local'] } as const;
const tickDuration = createMetric({
  name: 'game.simulation.tick.duration',
  description: 'Fixed-step execution duration',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const tickDelay = createMetric({
  name: 'game.simulation.tick.delay',
  description: 'Scheduling delay beyond the configured tick interval',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const dropped = createMetric({
  name: 'game.simulation.ticks.dropped',
  description: 'Whole ticks dropped by bounded catch-up',
  unit: '{tick}',
  type: 'counter',
  dimensions,
});
const failed = createMetric({
  name: 'game.simulation.failures',
  description: 'Failed authoritative executions',
  unit: '{failure}',
  type: 'counter',
  dimensions,
});
const inputAcknowledgment = createMetric({
  name: 'game.simulation.input.ack.duration',
  description:
    'Client submission to authoritative acknowledgment, including snapshot cadence',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const inputProcessing = createMetric({
  name: 'game.simulation.input.processing.duration',
  description:
    'Authority receipt to successful tick application, excluding transport and snapshot wait',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const snapshotAge = createMetric({
  name: 'game.simulation.snapshot.age',
  description: 'Age since the latest valid snapshot was received',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const pendingInputs = createMetric({
  name: 'game.simulation.prediction.pending',
  description: 'Unacknowledged local projections',
  unit: '{input}',
  type: 'histogram',
  dimensions,
});
const predictionError = createMetric({
  name: 'game.simulation.prediction.error',
  description:
    'Normalized local projection error at the acknowledged logical tick',
  unit: '1',
  type: 'histogram',
  dimensions,
});
const reconciliations = createMetric({
  name: 'game.simulation.reconciliations',
  description: 'Authoritative updates reconciled by a replica',
  unit: '{update}',
  type: 'counter',
  dimensions,
});

const frameInterval = createMetric({
  name: 'game.simulation.frame.interval',
  description: 'Spacing between presented live game frames',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const frames = createMetric({
  name: 'game.simulation.frames',
  description: 'Presented live game frames',
  unit: '{frame}',
  type: 'counter',
  dimensions,
});
const droppedFrames = createMetric({
  name: 'game.simulation.frames.dropped',
  description:
    'Presented live game frames that came later than one and a half 60 Hz frames',
  unit: '{frame}',
  type: 'counter',
  dimensions,
});
const presentationDelay = createMetric({
  name: 'game.simulation.presentation.delay',
  description: 'Authority now to the live court shown, for interpolated play',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const snapshotInterval = createMetric({
  name: 'game.simulation.snapshot.interval',
  description: 'Spacing between authoritative courts arriving at a device',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const playbackSnaps = createMetric({
  name: 'game.simulation.playback.snaps',
  description: 'Times the playback clock jumped instead of converging',
  unit: '{snap}',
  type: 'counter',
  dimensions,
});
const inputRender = createMetric({
  name: 'game.simulation.input.render.duration',
  description: 'A changed local control to the first frame showing it',
  unit: 's',
  type: 'histogram',
  dimensions,
});
const resyncs = createMetric({
  name: 'game.simulation.resyncs',
  description: 'Times a replica re-read the authority after losing it',
  unit: '{resync}',
  type: 'counter',
  dimensions,
});

function missedBudget(name: string, description: string) {
  return createMetric({
    name,
    description,
    unit: '{event}',
    type: 'counter',
    dimensions,
  });
}

const overFast = missedBudget(
  'game.simulation.work.over.two',
  'Live presentation callbacks taking at least 2 ms'
);
const overTail = missedBudget(
  'game.simulation.work.over.four',
  'Live presentation callbacks taking at least 4 ms'
);
const slowInput = missedBudget(
  'game.simulation.input.over.target',
  'Control changes waiting at least 25 ms for a presented position'
);
const missedRefresh = missedBudget(
  'game.simulation.refresh.missed',
  'Estimated missed refreshes at the observed display cadence'
);

export function simulationReplicaMeasures(mode: 'room' | 'matched' | 'local') {
  const attributes = { 'game.mode': mode };
  let snapsSeen = 0;
  let resyncsSeen = 0;
  let inputs = 0;
  let lateInputs = 0;
  function measure(sample: SimulationReplicaSample): void {
    for (const milliseconds of sample.acknowledgmentMs)
      inputAcknowledgment(milliseconds / 1000, attributes);
    for (const error of sample.predictionErrors)
      predictionError(error, attributes);
    for (const milliseconds of sample.inputRenderMs) {
      inputRender(milliseconds / 1000, attributes);
      inputs++;
      if (milliseconds >= 25) {
        lateInputs++;
        slowInput(1, attributes);
      }
    }
    snapshotAge(sample.snapshotAgeMs / 1000, attributes);
    pendingInputs(sample.pendingInputs, attributes);
    if (sample.presentationDelayMs !== null)
      presentationDelay(sample.presentationDelayMs / 1000, attributes);
    if (sample.arrivalIntervalMs !== null)
      snapshotInterval(sample.arrivalIntervalMs / 1000, attributes);
    if (sample.playbackSnaps > snapsSeen)
      playbackSnaps(sample.playbackSnaps - snapsSeen, attributes);
    snapsSeen = sample.playbackSnaps;
    if (sample.resyncs > resyncsSeen)
      resyncs(sample.resyncs - resyncsSeen, attributes);
    resyncsSeen = sample.resyncs;
    if (sample.reconciled) reconciliations(1, attributes);
  }
  return Object.assign(measure, {
    inspect: () => ({
      inputs,
      lateInputs,
      inputP95Under25: inputs ? lateInputs * 20 <= inputs : null,
    }),
  });
}

export function simulationFrameMeasures(mode: 'room' | 'matched' | 'local') {
  const attributes = { 'game.mode': mode };
  const missed = frameCadence();
  let count = 0;
  let measured = 0;
  let overTwo = 0;
  let overFour = 0;
  let lost = 0;
  let stalls = 0;
  function measure(intervalMs: number, workMs = Number.NaN): void {
    if (!(intervalMs > 0) || !Number.isFinite(intervalMs)) return;
    count++;
    recordExperience('play-frame', intervalMs);
    frameInterval(intervalMs / 1000, attributes);
    frames(1, attributes);
    if (intervalMs > 25) droppedFrames(1, attributes);
    const skipped = missed(intervalMs);
    lost += skipped;
    if (skipped > 0) missedRefresh(skipped, attributes);
    if (!Number.isFinite(workMs) || workMs < 0) return;
    measured++;
    if (workMs >= 2) {
      overTwo++;
      overFast(1, attributes);
    }
    if (workMs >= 4) {
      overFour++;
      overTail(1, attributes);
    }
    if (workMs >= 50) stalls++;
  }
  return Object.assign(measure, {
    inspect: () => ({
      count,
      measured,
      lost,
      stalls,
      workP95Under2: measured ? overTwo * 20 <= measured : null,
      workP99Under4: measured ? overFour * 100 <= measured : null,
      droppedUnderOnePerThousand: count ? lost * 1000 < count + lost : null,
    }),
  });
}

export function simulationMeasures(mode: 'room' | 'matched' | 'local') {
  const attributes = { 'game.mode': mode };
  return (sample: {
    durationMs: number;
    delayMs: number;
    droppedTicks: number;
  }): void => {
    tickDuration(sample.durationMs / 1000, attributes);
    tickDelay(sample.delayMs / 1000, attributes);
    if (sample.droppedTicks > 0) dropped(sample.droppedTicks, attributes);
  };
}

export function simulationFailed(mode: 'room' | 'matched' | 'local'): void {
  failed(1, { 'game.mode': mode });
}

export function simulationInputProcessingMeasures(
  mode: 'room' | 'matched' | 'local'
) {
  const attributes = { 'game.mode': mode };
  return (milliseconds: readonly number[]): void => {
    for (const sample of milliseconds)
      inputProcessing(sample / 1000, attributes);
  };
}
