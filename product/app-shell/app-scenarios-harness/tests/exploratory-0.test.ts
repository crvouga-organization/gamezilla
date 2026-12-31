import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { APP_TARGETS } from '../src/targets';
import { APP_BOUNDS } from './app-bounds';

exploratorySuite(APP_TARGETS, { ...APP_BOUNDS, seed: 'apps-j' });
