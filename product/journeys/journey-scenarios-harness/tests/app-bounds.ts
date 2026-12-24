import type { ExplorationBounds } from '@platform/exploratory-testing-shared/bounded-exploration';

export const APP_BOUNDS: ExplorationBounds = {
  seed: 'pull-request',
  batches: 2,
  scenariosPerBatch: 1,
  strategies: ['stateful'],
  auditShare: 0,
  minimizingReplays: 10,
};
