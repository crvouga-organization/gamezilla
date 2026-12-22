import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { MATCH_GATHERINGS, matchTarget } from '../src/targets';

exploratorySuite([matchTarget(MATCH_GATHERINGS.groups)], {
  seed: 'pull-request',
  batches: 8,
  scenariosPerBatch: 8,
});
