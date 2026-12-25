import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SPACES_TARGET } from '../src/targets';
import { APP_BOUNDS } from './app-bounds';

exploratorySuite([SPACES_TARGET], APP_BOUNDS);
