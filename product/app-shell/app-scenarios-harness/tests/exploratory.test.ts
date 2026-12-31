import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { APP_TARGETS } from '../src/targets';

exploratorySuite(APP_TARGETS, {
  seed: 'pull-request-a',
  batches: 6,
  schedulesPerBase: 2,
  scenariosPerBatch: 22,
  auditShare: 0.05,
  minimizingReplays: 20,
});
