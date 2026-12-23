import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { AUTH_TARGETS } from '../src/targets';

regressionSuite(AUTH_TARGETS, join(import.meta.dir, '..'));
