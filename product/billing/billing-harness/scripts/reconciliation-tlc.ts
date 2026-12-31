import { join } from 'node:path';
import {
  createTlcPool,
  type Simulation,
  simulateModel,
  type TlcLimits,
} from '@platform/formal-tools-server/tlc';
import type { TlcRun } from '@platform/formal-tools-server/tlc-output';
import { parseSimulationTrace } from './tla-trace';

export type { Simulation, TlcRun };
export type TlcResult = TlcRun | { readonly error: string };

const PACKAGE_ROOT = join(import.meta.dirname, '..');
export const RECONCILIATION_TLA_DIR = join(PACKAGE_ROOT, 'formal', 'tla');
const RECONCILIATION_MODULE = 'reconciliation.tla';
const PROJECT = {
  formalDir: PACKAGE_ROOT,
  tlaDir: RECONCILIATION_TLA_DIR,
  workDir: join(PACKAGE_ROOT, '.cache', 'tlc'),
};

const PULL_REQUEST_LIMITS: TlcLimits = {
  heapMb: 1024,
  timeoutMs: 120_000,
  jvm: ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1'],
  lanes: 4,
};

export const NIGHTLY_LIMITS: TlcLimits = {
  heapMb: 3072,
  timeoutMs: 25 * 60_000,
  jvm: ['-XX:+UseParallelGC'],
  lanes: 2,
};

export function runModuleTlcPool(
  moduleFile: string,
  configs: readonly string[],
  limits: TlcLimits = PULL_REQUEST_LIMITS
): Promise<readonly TlcResult[]> {
  return createTlcPool({ ...PROJECT, module: moduleFile, liveness: 'default' })(
    configs,
    limits
  );
}

export function runTlcPool(
  configs: readonly string[],
  limits: TlcLimits = PULL_REQUEST_LIMITS
): Promise<readonly TlcResult[]> {
  return runModuleTlcPool(RECONCILIATION_MODULE, configs, limits);
}

export async function simulateTraces(simulation: Simulation) {
  const result = await simulateModel(
    { ...PROJECT, module: RECONCILIATION_MODULE, limits: PULL_REQUEST_LIMITS },
    simulation
  );
  if ('error' in result) throw new Error(result.error);
  return result.map(parseSimulationTrace);
}
