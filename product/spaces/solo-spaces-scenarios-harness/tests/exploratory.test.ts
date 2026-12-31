import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SOLO_SPACES_TARGETS } from '../src/targets';

exploratorySuite(SOLO_SPACES_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 10,
  auditShare: 0.1,
  schedulesPerBase: 10,
});
