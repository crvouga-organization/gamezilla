import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { MEMBERSHIP_TARGETS } from '../src/targets';

regressionSuite(MEMBERSHIP_TARGETS, join(import.meta.dir, '..'));
