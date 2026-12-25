import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { BROWSER_DATABASE_TARGETS } from '../src/targets';

exploratorySuite(BROWSER_DATABASE_TARGETS, {
  seed: 'pull-request',
  batches: 10,
  scenariosPerBatch: 10,
  auditShare: 0.1,
  schedulesPerBase: 10,
});
