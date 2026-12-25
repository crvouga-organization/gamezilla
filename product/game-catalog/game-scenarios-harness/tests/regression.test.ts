import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { GAME_TARGETS } from '../src/targets';

regressionSuite(GAME_TARGETS, join(import.meta.dir, '..'));
