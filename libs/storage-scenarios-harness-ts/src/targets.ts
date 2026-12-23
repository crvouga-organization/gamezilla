import { INDEX_SAFETY_TARGET } from '@pkgs/db-indexes-root-harness-ts/index-safety-system';
import { RECONCILE_TARGET } from '@pkgs/db-schema-root-harness-ts/reconcile-world';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { INDEX_TARGET } from './index-target';
import { OUTBOX_TARGET } from './outbox-target';
import { SCHEMA_TARGET } from './schema-target';
import { TRANSACTION_TARGET } from './transaction-target';

export const STORAGE_TARGETS: readonly ScenarioTarget[] = [
  TRANSACTION_TARGET,
  SCHEMA_TARGET,
  INDEX_TARGET,
  OUTBOX_TARGET,
  INDEX_SAFETY_TARGET,
  RECONCILE_TARGET,
];
