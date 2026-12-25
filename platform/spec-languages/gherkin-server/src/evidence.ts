import { recordEvidence } from '@platform/conformance-server/evidence-store';
import type { Layer } from '@platform/conformance-shared/evidence';
import { sha256 } from '@platform/conformance-shared/evidence';

export type ScenarioVerdict = {
  readonly reportDir: string;
  readonly packageName: string;
  readonly featureUri: string;
  readonly featureSource: string;
  readonly layer: Layer;
  readonly scenarioName: string;
  readonly variant?: string | undefined;
  readonly status: 'pass' | 'fail';
  readonly cases?: readonly string[];
  readonly detail?: string | undefined;
};

export function scenarioObligationId(
  scenarioName: string,
  variant?: string
): string {
  return variant === undefined
    ? `scenario:${scenarioName}`
    : `scenario:${scenarioName} [${variant}]`;
}

export function recordScenario(verdict: ScenarioVerdict): void {
  recordEvidence(verdict.reportDir, {
    specUri: verdict.featureUri,
    kind: 'behavior',
    specSha256: sha256(verdict.featureSource),
    packageName: verdict.packageName,
    obligations: [
      {
        id: scenarioObligationId(verdict.scenarioName, verdict.variant),
        layer: verdict.layer,
        status: verdict.status,
        ...(verdict.status === 'pass' && verdict.cases?.length
          ? { cases: verdict.cases }
          : {}),
        ...(verdict.detail === undefined ? {} : { detail: verdict.detail }),
      },
    ],
  });
}
