import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { appTarget } from '../src/targets';
import { APP_BOUNDS } from './app-bounds';

exploratorySuite([appTarget()], { ...APP_BOUNDS, batches: 8 });
