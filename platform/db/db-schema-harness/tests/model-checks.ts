import { expect } from 'bun:test';
import {
  runTlc,
  TLC_TIMEOUT_MS,
  type TlcOutcome,
} from '@platform/db-schema-harness/tla-models';
import { resolveModelChecker } from '@platform/db-schema-harness/toolchain';

const toolchain = resolveModelChecker();
export const TEST_TIMEOUT_MS = TLC_TIMEOUT_MS + 60_000;

function verdict(outcome: TlcOutcome) {
  if (outcome.kind === 'pass') return { kind: 'pass' };
  if (outcome.kind === 'violation')
    return { kind: 'violation', property: outcome.property };
  return { kind: 'error', output: outcome.output.slice(-4000) };
}

export function expectPass(config: string, minimumStates: number): void {
  const outcome = runTlc(toolchain, config);
  expect(verdict(outcome)).toEqual({ kind: 'pass' });
  if (outcome.kind === 'pass')
    expect(outcome.distinct).toBeGreaterThan(minimumStates);
}

export function expectViolation(config: string, property: string): void {
  expect(verdict(runTlc(toolchain, config))).toEqual({
    kind: 'violation',
    property,
  });
}
