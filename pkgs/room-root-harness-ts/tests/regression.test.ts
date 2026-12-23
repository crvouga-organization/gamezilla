import { join } from 'node:path';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { ROOM_TARGETS } from '../src/targets';

regressionSuite(ROOM_TARGETS, join(import.meta.dir, '..'));
