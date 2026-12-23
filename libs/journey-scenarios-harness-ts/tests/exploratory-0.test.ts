import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { PEOPLE_TARGET } from '../src/targets';
import { APP_BOUNDS } from './app-bounds';

exploratorySuite([PEOPLE_TARGET], APP_BOUNDS);
