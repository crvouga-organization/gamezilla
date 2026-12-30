import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type EvidenceRecord,
  evidenceKey,
  sha256,
} from '@platform/conformance-shared/evidence';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  evidenceDir,
  readEvidence,
  readVariantRequirements,
  recordEvidence,
  recordVariantRequirements,
  removeSpecEvidence,
} from '../src/evidence-store';

function withReport(check: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'evidence-store-'));
  try {
    check(dir);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}

const sample: EvidenceRecord = {
  specUri: 'product/play/specs/round-one.feature',
  packageName: '@product/play-harness',
  kind: 'behavior',
  specSha256: 'revision',
  obligations: [{ id: 'played', layer: 'system', status: 'pass' }],
};

test('independent packages and specifications with the same file prefix retain their own verdicts', () => {
  withReport((dir) => {
    const second = { ...sample, packageName: '@product/other-harness' };
    const third = {
      ...sample,
      specUri: sample.specUri.replace('round-one', 'round_one'),
    };
    expect(evidenceKey(third.specUri)).toBe(evidenceKey(sample.specUri));
    for (const record of [third, second, sample]) recordEvidence(dir, record);
    expect(readEvidence(dir)).toEqual({
      records: [second, sample, third],
      malformed: [],
    });
    removeSpecEvidence(dir, sample.specUri);
    expect(readEvidence(dir)).toEqual({ records: [third], malformed: [] });
  });
});

test('the order of merged obligation ids is stable across locales', () => {
  withReport((dir) => {
    for (const id of ['a', 'Z', 'b']) {
      recordEvidence(dir, {
        ...sample,
        obligations: [{ id, layer: 'system', status: 'pass' }],
      });
    }
    const [record] = readEvidence(dir).records;
    expect(record?.obligations.map(({ id }) => id)).toEqual(['Z', 'a', 'b']);
  });
});

test('a retry supersedes its earlier evidence without hiding malformed files', () => {
  withReport((dir) => {
    const folder = evidenceDir(dir);
    mkdirSync(folder);
    const legacy = join(
      folder,
      `${evidenceKey(sample.specUri)}.${sha256('played').slice(0, 16)}.json`
    );
    writeFileSync(legacy, JSON.stringify(sample));
    expect(readEvidence(dir).records).toEqual([sample]);
    const bad = join(folder, 'invalid.json');
    writeFileSync(bad, '{');
    const fresh = { ...sample, specSha256: 'new revision' };
    recordEvidence(dir, fresh);
    recordEvidence(dir, fresh);
    expect(readEvidence(dir)).toEqual({ records: [fresh], malformed: [bad] });
    expect(readdirSync(folder).every((file) => file.endsWith('.json'))).toBe(
      true
    );
  });
});

test('variant declarations keep packages with colliding prefixes separate', () => {
  withReport((dir) => {
    const first = {
      packageName: '@product/play-harness',
      variants: ['local'],
      required: {},
    };
    const second = { ...first, packageName: '@product/play/harness' };
    const folder = join(dir, 'variants');
    mkdirSync(folder);
    writeFileSync(
      join(folder, `${evidenceKey(first.packageName)}.json`),
      JSON.stringify({ ...first, variants: ['old'] })
    );
    for (const item of [second, first]) recordVariantRequirements(dir, item);
    expect(readVariantRequirements(dir)).toEqual({
      requirements: [first, second],
      malformed: [],
    });
  });
});
