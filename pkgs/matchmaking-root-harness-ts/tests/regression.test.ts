import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { MATCHMAKING_TARGETS } from '../src/targets';

regressionSuite(MATCHMAKING_TARGETS, join(import.meta.dir, '..'));
