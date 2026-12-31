import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { bundlePhoneScript, phoneTarget } from './phone-target';

export const PHONE_DATABASE_TARGETS: readonly ScenarioTarget[] = [
  phoneTarget({ script: await bundlePhoneScript() }),
];
