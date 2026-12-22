import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { MATCHED_TARGETS, RULES_TARGETS } from '../src/targets';

regressionSuite(
  [...RULES_TARGETS, ...MATCHED_TARGETS],
  join(import.meta.dir, '../regressions')
);
