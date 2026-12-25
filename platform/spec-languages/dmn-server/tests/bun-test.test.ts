import './fixtures/access.binding';

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { readEvidence } from '@platform/conformance-server/evidence-store';
import { runDecisionSpec } from '@platform/dmn-server/bun-test';
import { removeTree } from '@platform/fs-server/remove-tree';

const REPORT = join(import.meta.dir, '../.cache/test-reports/bun-test');
removeTree(REPORT, { whenLocked: 'leave' });

runDecisionSpec({
  packageName: '@platform/dmn',
  specPath: join(import.meta.dir, 'fixtures/access.dmn'),
  specUri: 'platform/spec-languages/dmn-server/tests/fixtures/access.dmn',
  reportDir: REPORT,
});

describe('evidence', () => {
  test('every obligation of the spec is recorded as passed', () => {
    const { records, malformed } = readEvidence(REPORT);
    expect(malformed).toEqual([]);
    expect(records).toHaveLength(1);
    const [record] = records;
    expect(record?.kind).toBe('decisions');
    expect(record?.specUri).toBe(
      'platform/spec-languages/dmn-server/tests/fixtures/access.dmn'
    );
    expect(
      record?.obligations.map((o) => [o.id, o.layer, o.status, o.detail])
    ).toEqual([
      [
        'agree:access:application decision',
        'implementation',
        'pass',
        '54 cases',
      ],
      ['agree:access:client gating', 'implementation', 'pass', '36 cases'],
      ['agree:access:server enforcement', 'implementation', 'pass', '54 cases'],
      ['bound', 'implementation', 'pass', '3 layers over access'],
      [
        'complete:access',
        'specification',
        'pass',
        'every input combination has an answer',
      ],
      [
        'consistent:access',
        'specification',
        'pass',
        'no input combination is answered twice',
      ],
      ['valid', 'specification', 'pass', 'decisions: access'],
    ]);
  });
});
