import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { everybodyTarget, rightsTarget } from './command-target';

export const RIGHTS_TARGET = rightsTarget();
export const EVERYBODY_TARGET = everybodyTarget();
export const COMMAND_TARGETS: readonly ScenarioTarget[] = [
  RIGHTS_TARGET,
  EVERYBODY_TARGET,
];
