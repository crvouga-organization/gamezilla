import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { PROVIDER_DEFECTS } from './sign-in-defects';

knownDefectSuite(PROVIDER_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'hidden-address',
  minimizingReplays: 20,
});
