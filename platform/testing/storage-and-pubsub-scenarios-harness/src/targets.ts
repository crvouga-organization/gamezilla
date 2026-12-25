import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { BROADCAST_TARGET } from './broadcast-target';
import { KEY_VALUE_TARGET } from './key-value-target';
import { OBJECT_TARGET } from './object-target';

export const INFRASTRUCTURE_TARGETS: readonly ScenarioTarget[] = [
  KEY_VALUE_TARGET,
  OBJECT_TARGET,
  BROADCAST_TARGET,
];
