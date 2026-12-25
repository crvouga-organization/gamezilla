import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { INFRASTRUCTURE_TARGETS } from '../src/targets';

regressionSuite(INFRASTRUCTURE_TARGETS, join(import.meta.dir, '..'));
