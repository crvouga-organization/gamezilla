import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { INFRASTRUCTURE_TARGETS } from '../src/targets';

regressionSuite(
  INFRASTRUCTURE_TARGETS,
  join(import.meta.dir, '../regressions')
);
