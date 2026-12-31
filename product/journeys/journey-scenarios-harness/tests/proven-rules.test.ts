import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { JOURNEY_TARGETS } from '../src/targets';
import { APP_DEFECTS, SCREEN_DEFECTS } from './app-defects';
import { FEEDBACK_DEFECTS } from './feedback-defects';

everyRuleCanFail(JOURNEY_TARGETS, [
  ...APP_DEFECTS,
  ...FEEDBACK_DEFECTS,
  ...SCREEN_DEFECTS,
]);
