import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { journeyTargets } from '../src/targets';
import { lookWhenEveryStepWasPossible } from './defect-checks';

regressionSuite(
  journeyTargets(lookWhenEveryStepWasPossible),
  join(import.meta.dir, '..'),
  { index: 2, total: 3 }
);
