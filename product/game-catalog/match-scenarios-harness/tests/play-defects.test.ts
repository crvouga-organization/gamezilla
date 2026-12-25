import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { PLAY_DEFECTS } from './match-defects';

knownDefectSuite(PLAY_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'play-5',
  minimizingReplays: 40,
});
