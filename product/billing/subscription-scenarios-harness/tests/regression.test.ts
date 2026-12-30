import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { SUBSCRIPTION_TARGETS } from '../src/targets';

regressionSuite(SUBSCRIPTION_TARGETS, join(import.meta.dir, '..'));
