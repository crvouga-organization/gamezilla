import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { ARCADE_TARGETS } from '../src/targets';

regressionSuite(ARCADE_TARGETS, join(import.meta.dir, '../regressions'));
