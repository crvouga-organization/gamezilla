import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { WANDER_TARGETS } from '../src/targets';

exploratorySuite(WANDER_TARGETS, {
  seed: 'pull-request-1',
  batches: 12,
  scenariosPerBatch: 1,
  strategies: ['stateful', 'faults'],
  faultProbeSteps: 8,
  auditShare: 0,
  minimizingReplays: 10,
});
