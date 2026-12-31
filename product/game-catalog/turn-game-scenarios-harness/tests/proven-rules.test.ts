import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { TURN_GAME_TARGETS } from '../src/targets';
import {
  BOARD_GAME_DEFECTS,
  CHESS_DEFECTS,
  HIDDEN_GAME_DEFECTS,
  MATCHED_DEFECTS,
  RECORD_DEFECTS,
} from './rules-defects';

everyRuleCanFail(TURN_GAME_TARGETS, [
  ...BOARD_GAME_DEFECTS,
  ...CHESS_DEFECTS,
  ...HIDDEN_GAME_DEFECTS,
  ...MATCHED_DEFECTS,
  ...RECORD_DEFECTS,
]);
