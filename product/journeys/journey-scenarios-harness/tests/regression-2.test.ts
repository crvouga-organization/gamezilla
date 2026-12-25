import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { journeyTargets } from '../src/targets';
import { lookWhenEveryStepWasPossible } from './defect-checks';

regressionSuite(
  journeyTargets(lookWhenEveryStepWasPossible),
  join(import.meta.dir, '..'),
  { index: 2, total: 3 }
);
