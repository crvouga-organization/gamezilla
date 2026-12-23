import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { LIVE_GAME_TARGETS } from '../src/targets';

exploratorySuite(LIVE_GAME_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 10,
  schedulesPerBase: 20,
});
