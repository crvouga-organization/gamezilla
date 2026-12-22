import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { GAME_TARGETS } from '../src/targets';

regressionSuite(GAME_TARGETS, join(import.meta.dir, '../regressions'));
