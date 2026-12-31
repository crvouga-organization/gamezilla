import {
  knownDefectSuite,
  sweptDefectSuite,
} from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { strikesAmidWork } from '../src/strikes';
import { HAND_OVER_DEFECTS, TRANSACTION_DEFECTS } from './hand-over-defects';

sweptDefectSuite(HAND_OVER_DEFECTS, strikesAmidWork);

knownDefectSuite(TRANSACTION_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'a',
  batches: 60,
  minimizingReplays: 10,
});
