import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { OLD_NEWS_DEFECTS } from './space-defects';

knownDefectSuite(OLD_NEWS_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });
