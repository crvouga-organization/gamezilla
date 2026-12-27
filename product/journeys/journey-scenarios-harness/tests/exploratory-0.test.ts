import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { appTarget, PEOPLE_TARGET } from '../src/targets';
import { APP_BOUNDS } from './app-bounds';

exploratorySuite([PEOPLE_TARGET], APP_BOUNDS);

exploratorySuite([appTarget()], { ...APP_BOUNDS, batches: 8 });
