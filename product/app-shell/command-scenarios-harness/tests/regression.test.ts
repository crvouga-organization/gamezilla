import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { COMMAND_TARGETS } from '../src/targets';

regressionSuite(COMMAND_TARGETS, join(import.meta.dir, '..'));
