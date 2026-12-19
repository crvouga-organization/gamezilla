import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { DEFAULT_CANARY_POLICY } from '@libs/infra-server-ts/canary';
import { verifiedUpload } from '@libs/infra-server-ts/promote';
import {
  PROMOTION_SMOKE_POLICY,
  ROLLBACK_BUDGET_SECONDS,
  smokeWorstCaseSeconds,
} from '@libs/infra-server-ts/release-health';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { workflowJobs } from './workflow-jobs.ts';

const jobs = workflowJobs('deploy.yml');

// regression: release-version-id-masked-output
test('the uploaded version id reaches promotion as an artifact, never as a job output', () => {
  const build = present(jobs['release-build'], "jobs['release-build']");
  expect(Object.keys(build.outputs ?? {})).toEqual(['mode', 'record_sha256']);
  expect(build.outputs?.['record_sha256']).toBe(
    '${{ steps.record.outputs.sha256 }}'
  );
  const handOver = build.steps.find((step) =>
    step.name?.startsWith('Hand the')
  );
  expect(handOver?.uses).toMatch(/^actions\/upload-artifact@/);
  const promote = present(jobs['release-promote'], "jobs['release-promote']");
  const fetched = promote.steps.findIndex((step) =>
    step.uses?.startsWith('actions/download-artifact@')
  );
  const switched = promote.steps.findIndex((step) =>
    step.name?.startsWith('Switch traffic')
  );
  expect(fetched).toBeGreaterThanOrEqual(0);
  expect(fetched).toBeLessThan(switched);
  expect(promote.steps[switched]?.env?.['VERSION_ID']).toBeUndefined();
  expect(promote.steps[switched]?.env?.['RELEASE_RECORD_SHA256']).toBe(
    '${{ needs.release-build.outputs.record_sha256 }}'
  );
  expect(promote.steps[switched]?.env?.['RELEASE_RECORD']).toBe(
    '${{ runner.temp }}/release-version/release-upload.json'
  );
});

test('promotion accepts only the exact upload record for its own commit', () => {
  const commit = 'a'.repeat(40);
  const versionId = '22222222-2222-4222-8222-222222222222';
  const encode = (mode: string, version: string) =>
    new TextEncoder().encode(
      JSON.stringify({
        message: commit,
        previous: null,
        upload: { mode, versionId: version },
      })
    );
  const digest = (record: Uint8Array) =>
    createHash('sha256').update(record).digest('hex');
  const valid = encode('version', versionId);
  expect(verifiedUpload(valid, digest(valid), commit)).toBe(versionId);
  expect(() => verifiedUpload(valid, digest(valid), 'b'.repeat(40))).toThrow(
    'this commit'
  );
  expect(() => verifiedUpload(valid, '', commit)).toThrow('digest');
  expect(() =>
    verifiedUpload(
      encode('version', versionId.replaceAll('2', '3')),
      digest(valid),
      commit
    )
  ).toThrow('digest');
  for (const invalid of [
    encode('migration', versionId),
    encode('version', `${versionId}\nEXTRA=value`),
  ]) {
    expect(() => verifiedUpload(invalid, digest(invalid), commit)).toThrow(
      'this commit'
    );
  }
});

test('the final traffic check reserves the configured probe and recovery windows', () => {
  const step = jobs['release-promote']?.steps.find((item) =>
    item.run?.includes('scripts/promote.ts')
  );
  const policy = DEFAULT_CANARY_POLICY;
  const samples = policy.baselineSamples + policy.canarySamples;
  const probeMs =
    samples * policy.probeTimeoutMs +
    (samples - 2) * policy.sampleIntervalMs +
    policy.settleMs;
  const required =
    Math.ceil(probeMs / 1000) +
    smokeWorstCaseSeconds(PROMOTION_SMOKE_POLICY) +
    ROLLBACK_BUDGET_SECONDS;
  expect(
    Number(step?.env?.['PROMOTION_WINDOW_SECONDS'])
  ).toBeGreaterThanOrEqual(required);
  expect(step?.run).toContain('remaining < PROMOTION_WINDOW_SECONDS');
});
