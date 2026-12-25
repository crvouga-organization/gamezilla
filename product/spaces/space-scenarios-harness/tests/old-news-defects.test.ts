import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { OLD_NEWS_DEFECTS } from './space-defects';

knownDefectSuite(OLD_NEWS_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });
