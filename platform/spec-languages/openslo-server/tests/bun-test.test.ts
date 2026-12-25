import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readEvidence } from '@platform/conformance-server/evidence-store';
import { runObjectiveSpec } from '@platform/openslo-server/bun-test';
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
