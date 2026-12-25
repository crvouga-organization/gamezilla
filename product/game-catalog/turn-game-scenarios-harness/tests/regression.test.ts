import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { TURN_GAME_TARGETS } from '../src/targets';

regressionSuite(TURN_GAME_TARGETS, join(import.meta.dir, '..'));
