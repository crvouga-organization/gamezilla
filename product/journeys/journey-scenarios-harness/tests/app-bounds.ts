import type { ExplorationBounds } from '@platform/exploratory-testing-shared/bounded-exploration';

export const APP_BOUNDS: ExplorationBounds = {
  seed: 'pull-request',
  batches: 3,
  scenariosPerBatch: 1,
  strategies: ['stateful', 'faults'],
  faultProbeSteps: 8,
  auditShare: 0,
  minimizingReplays: 10,
};
