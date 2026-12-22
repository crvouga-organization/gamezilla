import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { PUZZLE_TARGETS } from '../src/targets';

regressionSuite(PUZZLE_TARGETS, join(import.meta.dir, '../regressions'));
