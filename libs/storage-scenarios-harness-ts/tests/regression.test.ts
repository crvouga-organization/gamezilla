import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { STORAGE_TARGETS } from '../src/targets';

regressionSuite(STORAGE_TARGETS, join(import.meta.dir, '../regressions'));
