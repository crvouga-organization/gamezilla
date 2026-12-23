import type { ExplorationBounds } from '@pkgs/exploratory-testing-shared-ts/bounded-exploration';

export const APP_BOUNDS: ExplorationBounds = {
  seed: 'pull-request',
  batches: 2,
  scenariosPerBatch: 1,
  strategies: ['stateful'],
  auditShare: 0,
  minimizingReplays: 10,
};
