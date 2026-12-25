import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { OUTBOX_DEFECTS } from './outbox-defects';

knownDefectSuite(OUTBOX_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });
