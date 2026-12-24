import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { PUZZLE_TARGETS } from '../src/targets';

regressionSuite(PUZZLE_TARGETS, join(import.meta.dir, '..'));
