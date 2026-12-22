import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { SERVICE_TARGETS } from '../src/targets';

regressionSuite(SERVICE_TARGETS, join(import.meta.dir, '../regressions'));
