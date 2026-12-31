import { diffSnapshots } from '@platform/db-schema-shared/schema-evolution';
import type { Snapshot } from '@platform/db-schema-shared/types';
import type { LintDiagnostic, LintSeverity } from './types';

function severityOf(severity: 'fatal' | 'warning'): LintSeverity {
  return severity === 'fatal' ? 'error' : 'warning';
}

const RULE_CODES: Readonly<Record<string, string>> = {
  'table-removed': 'EV001',
  'column-removed': 'EV002',
  'column-type-changed': 'EV003',
  'retired-column-type-changed': 'EV004',
  'retired-entry-removed': 'EV005',
  'physical-override-added': 'EV006',
  'unique-index-added': 'EV007',
};

export function lintSchemaEvolution(
  prev: Snapshot,
  next: Snapshot
): readonly LintDiagnostic[] {
  return diffSnapshots(prev, next).map((violation) => ({
    code: RULE_CODES[violation.rule] ?? 'EV999',
    severity: severityOf(violation.severity),
    message: violation.message,
  }));
}
