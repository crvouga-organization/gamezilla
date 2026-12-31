import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { MATCH_TARGETS } from '../src/targets';
import { MATCH_DEFECTS } from './match-defects';

everyRuleCanFail(MATCH_TARGETS, [...MATCH_DEFECTS]);
