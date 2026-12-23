import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { SYNC_ENGINE_TARGETS } from '../src/targets';

regressionSuite(SYNC_ENGINE_TARGETS, join(import.meta.dir, '..'));
