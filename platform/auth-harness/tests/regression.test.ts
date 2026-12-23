import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { AUTH_TARGETS } from '../src/targets';

regressionSuite(AUTH_TARGETS, join(import.meta.dir, '..'));
