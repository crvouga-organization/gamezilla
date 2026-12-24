import { alertedObjective } from '@platform/openslo-shared/alert-policy';
import type { OpenSloDoc } from '@platform/openslo-shared/model';
import type { AlertRule } from './alert-rule';
import { ruleKey } from './alert-rule';
import { slicesWhere } from './companion-alerts';
import { badOf } from './indicator-counts';
import {
  investigationCommand,
  metricBackedSlos,
  metricIndicatorOf,
  runbookFor,
  tierOf,
  tierSeverity,
} from './slo-alerts';

const INTEGRITY_WINDOW = '5m';

export function integrityRules(
  docs: readonly OpenSloDoc[]
): readonly AlertRule[] {
  return metricBackedSlos(docs)
    .filter((slo) => alertedObjective(slo).target === 1)
    .map((slo) => {
      const indicator = metricIndicatorOf(slo);
      return {
        key: ruleKey(`integrity:${slo.name}`),
        name: `${slo.displayName ?? slo.name}: integrity violation`,
        window: INTEGRITY_WINDOW,
        severity: tierSeverity(tierOf(slo)),
        owner: indicator.owner,
        covers: [slo.name],
        summary:
          'A zero-tolerance promise was violated. Contain the affected operation and preserve evidence. There is no error budget; readiness remains breached over the objective window.',
        runbook: runbookFor(slo.name),
        investigate: investigationCommand({
          indicator,
          lookback: INTEGRITY_WINDOW,
        }),
        productionOnly: false,
        metrics: [indicator.metric],
        firing: slicesWhere(indicator, INTEGRITY_WINDOW, (counts) =>
          badOf(counts) > 0 ? badOf(counts) : null
        ),
      };
    });
}
