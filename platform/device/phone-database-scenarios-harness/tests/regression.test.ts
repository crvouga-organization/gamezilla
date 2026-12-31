import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { PHONE_DATABASE_TARGETS } from '../src/targets';

regressionSuite(PHONE_DATABASE_TARGETS, join(import.meta.dir, '..'));
