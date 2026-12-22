import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { LIVE_GAME_TARGETS } from '../src/targets';

regressionSuite(LIVE_GAME_TARGETS, join(import.meta.dir, '../regressions'));
