import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { GAME_TARGETS } from '../src/targets';
import { BOARD_DEFECTS } from './board-defects';
import { TABLE_DEFECTS } from './table-defects';

everyRuleCanFail(GAME_TARGETS, [...BOARD_DEFECTS, ...TABLE_DEFECTS]);
