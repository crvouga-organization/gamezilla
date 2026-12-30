import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { MEMBERSHIP_TARGETS } from '../src/targets';

regressionSuite(MEMBERSHIP_TARGETS, join(import.meta.dir, '..'));
