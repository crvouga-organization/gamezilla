import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { ARCADE_TARGETS } from '../src/targets';

regressionSuite(ARCADE_TARGETS, join(import.meta.dir, '..'));
