import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { QUESTION_TARGETS } from '../src/targets';

regressionSuite(QUESTION_TARGETS, join(import.meta.dir, '..'));
