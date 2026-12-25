import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { REALTIME_TARGETS } from '../src/targets';

regressionSuite(REALTIME_TARGETS, join(import.meta.dir, '..'));
