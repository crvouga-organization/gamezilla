import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SPACE_TARGETS } from '../src/targets';

exploratorySuite(SPACE_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 12,
});
