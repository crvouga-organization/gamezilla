import { expect, test } from 'bun:test';
import {
  checkHolds,
  TLA_CHECKS,
} from '@platform/db-indexes-formal-harness/tla-checks';
import { runTlc } from '@platform/db-indexes-formal-harness/tlc';
import { RUN_TIMEOUT_MS } from '@platform/db-indexes-formal-harness/tool-run';

export function runModelChecks(part: 'all' | 'one counterexample'): void {
  const checks = TLA_CHECKS.filter((check) => !check.nightly);
  const counterexamples = checks.filter((it) => it.expectation !== 'pass');
  for (const check of part === 'all' ? checks : counterexamples.slice(0, 1)) {
    test(
      `${check.id} ${check.config} ${check.expectation === 'pass' ? 'passes' : `violates ${check.violates}`}`,
      () => {
        const result = runTlc(check.config);
        if ('error' in result) throw new Error(result.error);
        const tail = result.output.slice(-2000);
        expect(checkHolds(check, result), tail).toBe(true);
      },
      RUN_TIMEOUT_MS + 60_000
    );
  }
}
