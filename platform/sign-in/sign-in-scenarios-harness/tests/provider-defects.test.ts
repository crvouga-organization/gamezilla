import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { PROVIDER_DEFECTS } from './sign-in-defects';

knownDefectSuite(PROVIDER_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'hidden-address',
  minimizingReplays: 20,
});
