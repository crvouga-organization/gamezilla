import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { MATCHMAKING_TARGETS } from '../src/targets';

regressionSuite(MATCHMAKING_TARGETS, join(import.meta.dir, '..'));
