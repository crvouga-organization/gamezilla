import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { SYNC_ENGINE_TARGETS } from '../src/targets';

regressionSuite(SYNC_ENGINE_TARGETS, join(import.meta.dir, '..'));
