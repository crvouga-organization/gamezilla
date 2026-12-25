import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { SCHEMA_DEFECTS } from './schema-defects';

knownDefectSuite(SCHEMA_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });
