import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { PLAY_DEFECTS } from './match-defects';

knownDefectSuite(PLAY_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'play-5',
  minimizingReplays: 40,
});
