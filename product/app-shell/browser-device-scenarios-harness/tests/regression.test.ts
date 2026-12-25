import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { BROWSER_DEVICE_TARGETS } from '../src/targets';

regressionSuite(BROWSER_DEVICE_TARGETS, join(import.meta.dir, '..'));
