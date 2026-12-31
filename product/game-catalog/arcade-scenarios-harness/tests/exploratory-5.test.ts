import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ROOM_TARGETS } from '../src/targets';

exploratorySuite(ROOM_TARGETS, {
  seed: 'pull-request',
  strategies: ['rare', 'faults'],
  batches: 2,
  scenariosPerBatch: 8,
});
