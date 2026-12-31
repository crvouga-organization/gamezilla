import type { OpenSloDoc } from '@platform/openslo-shared/model';
import type { AlertRule } from './alert-rule';
import {
  budgetSpentRules,
  certificateRules,
  failureCountRules,
} from './companion-alerts';
import { evidenceFreshnessRules } from './evidence-freshness';
import { integrityRules } from './integrity-alerts';
import { PIPELINE_ALERTS } from './pipeline-alerts';

export function alertRules(docs: readonly OpenSloDoc[]): readonly AlertRule[] {
  return [
    ...PIPELINE_ALERTS,
    ...integrityRules(docs),
    ...certificateRules(),
    ...failureCountRules(docs),
    ...evidenceFreshnessRules(docs),
    ...budgetSpentRules(docs),
  ];
}
