import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TlcRun } from '@platform/formal-tools-server/tlc-output';
import { runTlcPool } from '@platform/room-formal-harness/formal-tools';
import { parseWith, shape } from '@platform/room-formal-harness/json-guard';
import { required } from '@platform/room-formal-harness/required';
import {
  list,
  oneOf,
  optional,
  text,
} from '@platform/room-formal-harness/value-guards';

const checkGuard = shape({
  id: text,
  config: text,
  kind: oneOf<'safety' | 'liveness' | 'mutant'>([
    'safety',
    'liveness',
    'mutant',
  ]),
  properties: optional(list(text)),
  violates: optional(text),
  violationMessage: optional(text),
  expect: oneOf<'pass' | 'violation'>(['pass', 'violation']),
});

export const manifest = parseWith(
  shape({
    checks: list(checkGuard),
    nightly: list(checkGuard),
    bounds: list(text),
    notEstablished: list(text),
  }),
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../formal/tla/manifest.json'),
      'utf8'
    )
  ),
  'the TLA manifest'
);

type Check = (typeof manifest.checks)[number];

function expectAsListed(
  check: Check,
  run: TlcRun | { readonly error: string }
): void {
  if ('error' in run) {
    expect(run.error, check.config).toBe('');
    return;
  }
  if (check.expect === 'pass') {
    expect(run.exitCode, `${check.config}\n${run.output.slice(-1500)}`).toBe(0);
    expect(run.output, check.config).toContain(
      'Model checking completed. No error has been found.'
    );
    expect(run.distinctStates ?? 0, check.config).toBeGreaterThan(1);
    return;
  }
  expect(run.exitCode, `${check.config} must be violated`).not.toBe(0);
  expect(run.output, check.config).toContain(check.violationMessage ?? '');
}

export function runModelChecks(part: 'all' | 'one counterexample'): void {
  const counterexamples = manifest.checks.filter((it) => it.expect !== 'pass');
  const checks = part === 'all' ? manifest.checks : counterexamples.slice(0, 1);
  const configs = [...new Set(checks.map((check) => check.config))];
  const pooled = runTlcPool(configs);
  test(`${part === 'all' ? 'every TLC configuration' : 'one mutant'} passes or fails exactly as the manifest says`, async () => {
    const results = await pooled;
    for (const check of checks) {
      const run = results[configs.indexOf(check.config)];
      expectAsListed(check, required(run, check.config));
    }
  }, 280_000);
}
