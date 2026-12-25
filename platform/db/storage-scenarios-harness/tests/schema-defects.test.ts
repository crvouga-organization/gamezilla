import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SCHEMA_DEFECTS } from './schema-defects';

knownDefectSuite(SCHEMA_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });
