import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { appsTarget } from './app-target';

export const APP_TARGETS: readonly ScenarioTarget[] = [appsTarget()];
