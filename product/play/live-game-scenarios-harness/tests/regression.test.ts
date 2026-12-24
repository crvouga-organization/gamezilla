import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { LIVE_GAME_TARGETS } from '../src/targets';

regressionSuite(LIVE_GAME_TARGETS, join(import.meta.dir, '..'));
