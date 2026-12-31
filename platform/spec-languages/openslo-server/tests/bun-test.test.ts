import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readEvidence } from '@platform/conformance-server/evidence-store';
import {
  checkObjectiveDocument,
  runObjectiveSpec,
} from '@platform/openslo-server/bun-test';
import './openslo/index';
import { removeTree } from '@platform/fs-server/remove-tree';

const SPEC_URI =
  'platform/spec-languages/openslo-server/tests/fixtures/note-delivery.openslo.yaml';
const REPORT_DIR = join(import.meta.dir, '../.cache/test-bridge');

removeTree(REPORT_DIR, { whenLocked: 'leave' });

runObjectiveSpec({
  packageName: '@platform/openslo',
  specPath: join(import.meta.dir, 'fixtures/note-delivery.openslo.yaml'),
  specUri: SPEC_URI,
  reportDir: REPORT_DIR,
});

test('records one passing obligation per objective, plus validity and binding', () => {
  const [record] = readEvidence(REPORT_DIR).records;
  if (record === undefined) throw new Error('no evidence recorded');
  expect(record.kind).toBe('objectives');
  expect(record.obligations.map((o) => [o.id, o.layer, o.status])).toEqual([
    ['bound', 'implementation', 'pass'],
    [
      'objective:note-delivery-hourly:every hour this week delivers',
      'implementation',
      'pass',
    ],
    [
      'objective:note-delivery-latency:p95 under 200 ms',
      'implementation',
      'pass',
    ],
    [
      'objective:note-delivery-latency:p99 under 500 ms',
      'implementation',
      'pass',
    ],
    [
      'objective:note-delivery-success:99% of notes delivered',
      'implementation',
      'pass',
    ],
    ['valid', 'specification', 'pass'],
  ]);
  const p95 = record.obligations.find((o) => o.id.endsWith('p95 under 200 ms'));
  expect(p95?.detail).toContain('vs target 0.95');
  expect(p95?.detail).toContain('considered');
});

test('document checks record validity alone, even when the syntax is invalid', () => {
  const reportDir = mkdtempSync(join(tmpdir(), 'objective-document-'));
  const options = {
    packageName: '@platform/openslo-server',
    specPath: join(import.meta.dir, 'fixtures/note-delivery.openslo.yaml'),
    specUri: SPEC_URI,
    reportDir,
  };
  try {
    const obligations = () =>
      readEvidence(reportDir).records.flatMap((record) =>
        record.obligations.map(({ id, layer, status }) => ({
          id,
          layer,
          status,
        }))
      );
    expect(checkObjectiveDocument(options).slos.length).toBeGreaterThan(0);
    expect(obligations()).toEqual([
      { id: 'valid', layer: 'specification', status: 'pass' },
    ]);
    const invalid = join(reportDir, 'invalid.openslo.yaml');
    writeFileSync(invalid, 'kind: [');
    expect(() =>
      checkObjectiveDocument({ ...options, specPath: invalid })
    ).toThrow('not a well-formed objective');
    expect(obligations()).toEqual([
      { id: 'valid', layer: 'specification', status: 'fail' },
    ]);
  } finally {
    removeTree(reportDir);
  }
});
