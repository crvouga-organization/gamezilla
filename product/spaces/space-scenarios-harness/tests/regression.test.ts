import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { SPACE_TARGETS } from '../src/targets';

regressionSuite(SPACE_TARGETS, join(import.meta.dir, '..'));
