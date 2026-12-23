import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ROOM_TARGETS } from '../src/targets';

exploratorySuite(ROOM_TARGETS, {
  seed: 'pull-request',
  batches: 14,
  scenariosPerBatch: 25,
});
