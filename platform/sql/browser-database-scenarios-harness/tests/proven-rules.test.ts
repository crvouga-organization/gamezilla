import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { BROWSER_DATABASE_TARGETS } from '../src/targets';
import {
  RECOVERY_DEFECTS,
  SAVING_DEFECTS,
  SHARING_DEFECTS,
} from './browser-defects';

everyRuleCanFail(BROWSER_DATABASE_TARGETS, [
  ...RECOVERY_DEFECTS,
  ...SAVING_DEFECTS,
  ...SHARING_DEFECTS,
]);
