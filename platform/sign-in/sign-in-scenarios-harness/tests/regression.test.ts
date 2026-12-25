import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { ACCOUNT_TARGETS } from '../src/targets';

regressionSuite(ACCOUNT_TARGETS, join(import.meta.dir, '..'));
