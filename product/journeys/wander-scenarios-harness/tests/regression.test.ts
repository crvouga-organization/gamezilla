import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { WANDER_TARGETS } from '../src/targets';

regressionSuite(WANDER_TARGETS, join(import.meta.dir, '..'));
