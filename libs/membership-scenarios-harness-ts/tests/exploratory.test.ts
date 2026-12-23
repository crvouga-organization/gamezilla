import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { MEMBERSHIP_TARGETS } from '../src/targets';

exploratorySuite(MEMBERSHIP_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});
