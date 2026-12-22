import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { REALTIME_TARGETS } from '../src/targets';

regressionSuite(REALTIME_TARGETS, join(import.meta.dir, '../regressions'));
