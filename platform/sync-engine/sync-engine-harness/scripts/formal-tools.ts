// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkLean as checkProofs } from '@platform/formal-tools-server/lean';
import { createTlcPool } from '@platform/formal-tools-server/tlc';
import type { TlcRun } from '@platform/formal-tools-server/tlc-output';
import * as z from 'zod';

const PACKAGE_ROOT = join(import.meta.dirname, '..');
const FORMAL_DIR = join(PACKAGE_ROOT, 'formal');
const TLA_DIR = join(FORMAL_DIR, 'tla');

const tlcCheck = z
  .object({
    id: z.string().min(1),
    config: z.string().min(1),
    kind: z.enum(['safety', 'liveness', 'mutant']),
    properties: z.array(z.string()).optional(),
    violates: z.string().trim().min(1).optional(),
    violationMessage: z.string().trim().min(1).optional(),
    expect: z.enum(['pass', 'violation']),
  })
  .refine(
    (check) =>
      check.expect === 'pass' ||
      (check.violates !== undefined && check.violationMessage !== undefined),
    'Expected violations require a property and a diagnostic'
  );

const tlcManifest = z.object({
  checks: z.array(tlcCheck).min(1),
  nightly: z.array(tlcCheck).min(1),
});

export function readTlcManifest() {
  return tlcManifest.parse(
    JSON.parse(readFileSync(join(TLA_DIR, 'manifest.json'), 'utf8'))
  );
}

export function tlcPassed(
  check: z.output<typeof tlcCheck>,
  run: TlcRun
): boolean {
  if (run.config !== check.config || run.exitCode === null) return false;
  if (check.expect === 'pass')
    return (
      run.exitCode === 0 &&
      (run.distinctStates ?? 0) > 1 &&
      run.output.includes('Model checking completed. No error has been found.')
    );
  return (
    run.exitCode !== 0 &&
    !!check.violationMessage &&
    run.output.includes(check.violationMessage)
  );
}

export function checkLean() {
  return checkProofs(FORMAL_DIR, 'syncproofs');
}
export const runTlcPool = createTlcPool({
  formalDir: FORMAL_DIR,
  tlaDir: TLA_DIR,
  workDir: join(PACKAGE_ROOT, '.cache', 'tlc'),
  module: 'protocol.tla',
  liveness: 'default',
});
