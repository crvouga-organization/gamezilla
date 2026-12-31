import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { STORAGE_TARGETS } from '../src/targets';
import { INDEX_DEFECTS, INDEX_SAFETY_DEFECTS } from './index-defects';
import { OUTBOX_DEFECTS } from './outbox-defects';
import { RECONCILE_DEFECTS } from './reconcile-defects';
import { SCHEMA_DEFECTS } from './schema-defects';
import { ISOLATION_DEFECTS, TRANSACTION_DEFECTS } from './transaction-defects';

everyRuleCanFail(STORAGE_TARGETS, [
  ...INDEX_DEFECTS,
  ...INDEX_SAFETY_DEFECTS,
  ...ISOLATION_DEFECTS,
  ...OUTBOX_DEFECTS,
  ...RECONCILE_DEFECTS,
  ...SCHEMA_DEFECTS,
  ...TRANSACTION_DEFECTS,
]);
