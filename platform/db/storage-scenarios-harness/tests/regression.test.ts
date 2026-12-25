import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { STORAGE_TARGETS } from '../src/targets';

regressionSuite(STORAGE_TARGETS, join(import.meta.dir, '..'));
