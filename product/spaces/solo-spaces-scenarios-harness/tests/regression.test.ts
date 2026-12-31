import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { SOLO_SPACES_TARGETS } from '../src/targets';

regressionSuite(SOLO_SPACES_TARGETS, join(import.meta.dir, '..'));
