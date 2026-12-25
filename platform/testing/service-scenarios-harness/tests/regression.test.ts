import { join } from 'node:path';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { SERVICE_TARGETS } from '../src/targets';

regressionSuite(SERVICE_TARGETS, join(import.meta.dir, '..'));
