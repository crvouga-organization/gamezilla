import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { MATCH_TARGETS } from '../src/targets';

regressionSuite(MATCH_TARGETS, join(import.meta.dir, '..'));
