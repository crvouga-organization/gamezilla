import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { APP_TARGETS } from '../src/targets';

regressionSuite(APP_TARGETS, join(import.meta.dir, '..'));
