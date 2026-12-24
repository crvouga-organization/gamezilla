import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  BOARD_GAME_DEFECTS,
  HIDDEN_GAME_DEFECTS,
  MATCHED_DEFECTS,
} from './rules-defects';

knownDefectSuite([
  ...BOARD_GAME_DEFECTS,
  ...HIDDEN_GAME_DEFECTS,
  ...MATCHED_DEFECTS,
]);
