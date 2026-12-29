import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  field,
  items,
  text,
  texts,
} from '@platform/outbox-formal-harness/formal-json';
import { TLA_DIR } from '@platform/outbox-formal-harness/paths';
import { runTlc } from '@platform/outbox-formal-harness/tlc';

export const manifestJson: unknown = JSON.parse(
  readFileSync(join(TLA_DIR, 'manifest.json'), 'utf8')
);

export const checks = items(field(manifestJson, 'checks'), 'checks').map(
  (entry) => {
    const expectation = text(field(entry, 'expect'), 'expect');
    return {
      id: text(field(entry, 'id'), 'id'),
      module: text(field(entry, 'module'), 'module'),
      config: text(field(entry, 'config'), 'config'),
      kind: text(field(entry, 'kind'), 'kind'),
      expectation,
      properties:
        expectation === 'pass'
          ? texts(field(entry, 'properties'), 'properties')
          : [],
      violates:
        expectation === 'violation'
          ? text(field(entry, 'violates'), 'violates')
          : '',
      violationMessage:
        expectation === 'violation'
          ? text(field(entry, 'violationMessage'), 'violationMessage')
          : '',
    };
  }
);

export function runModelChecks(part: 'all' | 'one counterexample'): void {
  const counterexamples = checks.filter((it) => it.expectation !== 'pass');
  for (const check of part === 'all' ? checks : counterexamples.slice(0, 1)) {
    const exhaustive = check.expectation === 'pass';
    test(`${check.id} ${check.config} ${exhaustive ? 'passes' : `violates ${check.violates}`}`, () => {
      const result = runTlc(check.module, check.config);
      if ('error' in result) throw new Error(result.error);
      const tail = result.output.slice(-2000);
      if (exhaustive) {
        expect(result.status, tail).toBe(0);
        expect(result.output, tail).toContain(
          'Model checking completed. No error has been found.'
        );
        expect(result.distinctStates ?? 0, tail).toBeGreaterThan(1000);
        return;
      }
      expect(result.status, tail).not.toBe(0);
      expect(result.output, tail).toContain(check.violationMessage);
    }, 300_000);
  }
}
