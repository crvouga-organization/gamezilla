import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { ROOM_TARGETS } from '../src/targets';

regressionSuite(ROOM_TARGETS, join(import.meta.dir, '..'));
