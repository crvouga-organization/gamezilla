import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { ACCOUNT_TARGETS } from '../src/targets';

exploratorySuite(ACCOUNT_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 10,
  schedulesPerBase: 20,
});
