import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { PHONE_DATABASE_TARGETS } from '../src/targets';

exploratorySuite(PHONE_DATABASE_TARGETS, {
  seed: 'pull-request',
  batches: 10,
  scenariosPerBatch: 10,
  auditShare: 0.1,
  schedulesPerBase: 10,
});
