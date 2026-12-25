import { present } from '@product/billing-harness/present-value';
import { readReconciliationManifest } from '@product/billing-harness/reconciliation-manifest';
import {
  runTlcPool,
  type TlcResult,
} from '@product/billing-harness/reconciliation-tlc';

export const manifest = readReconciliationManifest();

const configs = [
  ...new Set([
    ...manifest.checks.map((check) => check.config),
    ...manifest.conformance.witnesses,
  ]),
];

const pooled = runTlcPool(configs);

export async function pullRequestRun(config: string): Promise<TlcResult> {
  const index = configs.indexOf(config);
  if (index < 0)
    throw new Error(`${config} is not a pull-request configuration`);
  return present((await pooled)[index], '(await pooled)[index]');
}
