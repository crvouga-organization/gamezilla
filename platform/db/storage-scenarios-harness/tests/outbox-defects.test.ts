import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { OUTBOX_DEFECTS } from './outbox-defects';

knownDefectSuite(OUTBOX_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });
