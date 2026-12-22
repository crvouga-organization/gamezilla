import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { TURN_GAME_TARGETS } from '../src/targets';

regressionSuite(TURN_GAME_TARGETS, join(import.meta.dir, '..'));
