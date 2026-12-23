import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { ACCOUNT_TARGETS } from '../src/targets';

regressionSuite(ACCOUNT_TARGETS, join(import.meta.dir, '..'));
