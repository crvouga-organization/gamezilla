import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SOLO_SPACES_TARGETS } from '../src/targets';
import { SOLO_DEFECTS } from './planted-defects';

everyRuleCanFail(SOLO_SPACES_TARGETS, SOLO_DEFECTS);
