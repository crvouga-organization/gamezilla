import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  DEFAULT_CANARY_POLICY,
  isReadinessBody,
} from '@product/infra-server/canary';
import { artifactDigest, sha256 } from '@product/infra-server/cloudflare-wire';
import { promote, verifiedUpload } from '@product/infra-server/promote';
import {
  PROMOTION_SMOKE_POLICY,
  ROLLBACK_BUDGET_SECONDS,
  ROLLBACK_READ_TIMEOUT_MS,
  ROLLBACK_SWITCH_TIMEOUT_MS,
  smokeWorstCaseSeconds,
  trafficWindowMs,
} from '@product/infra-server/release-health';
import { healthy } from '@product/infra-server/rollback';
import {
  buildEvidence,
  releaseFiles,
  releaseSbom,
  uploadPrebuilt,
  verifyBuildEvidence,
} from '@product/infra-server/worker-deploy';
import type { ReleasePorts } from '@product/infra-server/worker-release';
import { NEW_VERSION, OLD_VERSION, REQUEST, world } from './promotion-world.ts';
import { workflowJobs } from './workflow-jobs.ts';

const jobs = workflowJobs('deploy.yml');
const root = resolve(import.meta.dir, '../../../..');
const files = {
  worker: sha256('worker'),
  assets: sha256('assets'),
  manifest: sha256('manifest'),
  configuration: sha256('config'),
};
const { materials } = buildEvidence(root);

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
  const encode = (
    mode: string,
    version: string,
    previous: string | null = OLD_VERSION
  ) =>
    new TextEncoder().encode(
      JSON.stringify({
        message: commit,
        previous,
        materials,
        files,
        artifact: artifactDigest(files),
        upload: { mode, versionId: version },
      })
    );
  const digest = (record: Uint8Array) =>
    createHash('sha256').update(record).digest('hex');
  const valid = encode('version', versionId);
  expect(verifiedUpload(valid, digest(valid), commit)).toEqual({
    versionId,
    previous: OLD_VERSION,
    artifact: artifactDigest(files),
    manifest: files.manifest,
    materials,
  });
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
    encode('version', OLD_VERSION),
    encode('version', versionId, null),
    encode('version', versionId, 'unrecorded'),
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
    policy.settleMs +
    policy.propagationTimeoutMs;
  const required =
    Math.ceil(
      (probeMs +
        5 * ROLLBACK_READ_TIMEOUT_MS +
        2 * ROLLBACK_SWITCH_TIMEOUT_MS) /
        1000
    ) +
    smokeWorstCaseSeconds(PROMOTION_SMOKE_POLICY) +
    ROLLBACK_BUDGET_SECONDS;
  expect(
    Number(step?.env?.['PROMOTION_WINDOW_SECONDS'])
  ).toBeGreaterThanOrEqual(required);
  expect(step?.run).toContain('remaining < PROMOTION_WINDOW_SECONDS');
});

function fixture(dir: string) {
  const worker = join(dir, '.cache/worker-modules');
  const dist = join(dir, 'dist');
  mkdirSync(worker, { recursive: true });
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(worker, 'worker.js'), 'import "./other.js"');
  writeFileSync(join(worker, 'other.js'), 'export default 42');
  writeFileSync(join(dist, 'index.html'), '<html/>');
  writeFileSync(join(dist, 'web.js'), 'export default 7');
  writeFileSync(
    join(dist, 'artifact-provenance.json'),
    JSON.stringify({
      schemaVersion: 1,
      algorithm: 'sha256',
      scope: 'release',
      commit: REQUEST.commit,
      files: [
        { path: '_headers', sha256: sha256('Cache-Control: no-cache') },
        { path: 'web.js', sha256: sha256('export default 7') },
        { path: 'index.html', sha256: sha256('<html/>') },
      ],
    })
  );
  writeFileSync(join(dist, '_headers'), 'Cache-Control: no-cache');
  const config = join(dir, '.cache/wrangler.prd.json');
  writeFileSync(
    config,
    JSON.stringify({
      main: '../.cache/worker-modules/worker.js',
      assets: { directory: '../dist' },
      no_bundle: true,
      find_additional_modules: true,
    })
  );
  return { config, worker, dist };
}

function uploads(onUpload: (args: readonly string[]) => void): ReleasePorts {
  return {
    wrangler: async (args) => {
      onUpload(args);
      return {
        exitCode: 0,
        stdout: '',
        stderr: '',
        output: [{ type: 'version-upload', version_id: NEW_VERSION }],
      };
    },
    probe: async () => true,
    sleep: async () => undefined,
    log: () => undefined,
  };
}

function request(config: string) {
  return {
    config,
    workerName: REQUEST.workerName,
    healthUrls: REQUEST.healthUrls,
    message: REQUEST.commit,
  };
}

test('the verified upload reaches canary and full traffic without another build, then contains a regression', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'verified-worker-'));
  try {
    const { config } = fixture(dir);
    let annotation: string | undefined;
    const prebuilt = await uploadPrebuilt(
      dir,
      uploads((args) => {
        expect(args.slice(0, 4)).toEqual([
          'versions',
          'upload',
          '--config',
          config,
        ]);
        annotation = args.at(-1);
      }),
      request(config),
      releaseFiles(dir, config, REQUEST.commit).manifest
    );
    expect(annotation).toBe(`${REQUEST.commit} sha256:${prebuilt.artifact}`);
    const record = {
      message: REQUEST.commit,
      previous: OLD_VERSION,
      materials,
      ...prebuilt,
    };
    const bytes = Buffer.from(JSON.stringify(record));
    const sbom = verifyBuildEvidence(
      root,
      bytes,
      sha256(bytes),
      REQUEST.commit
    );
    expect(sha256(sbom)).toBe(materials.sbom);
    const verified = verifiedUpload(bytes, sha256(bytes), REQUEST.commit);
    const w = world({
      relation: 'ahead',
      healthy: (version) => version !== NEW_VERSION,
    });
    const ports = {
      ...w.ports,
      call: async (...args: Parameters<typeof w.ports.call>) =>
        args[1].endsWith(`/versions/${NEW_VERSION}`)
          ? { id: NEW_VERSION, annotations: { 'workers/message': annotation } }
          : w.ports.call(...args),
    };
    await expect(promote(ports, { ...REQUEST, ...verified })).rejects.toThrow(
      'recovery health checks passed'
    );
    expect(
      w.posts.map((post) => post.versions.map((v) => v.percentage))
    ).toEqual([[90, 10], [100], [100]]);
    expect(w.live()).toBe(OLD_VERSION);
  } finally {
    removeTree(dir);
  }
});

test('a valid transport digest cannot conceal tampered build evidence', () => {
  const record = {
    message: REQUEST.commit,
    previous: OLD_VERSION,
    upload: { mode: 'version', versionId: NEW_VERSION },
    files,
    artifact: artifactDigest(files),
    materials,
  };
  for (const tampered of [
    { ...record, artifact: sha256('wrong') },
    { ...record, files: { ...record.files, worker: sha256('wrong') } },
    ...Object.keys(materials).map((key) => ({
      ...record,
      materials: { ...materials, [key]: sha256('wrong') },
    })),
    { ...record, materials: undefined },
  ]) {
    const changed = Buffer.from(JSON.stringify(tampered));
    expect(() =>
      verifyBuildEvidence(root, changed, sha256(changed), REQUEST.commit)
    ).toThrow(/artifact|materials/);
  }
});

test('release identity is reproducible and detects upload-time module, asset or config changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'prebuilt-worker-'));
  try {
    const { worker, dist, config } = fixture(join(dir, 'first'));
    const copy = fixture(join(dir, 'copy'));
    const target = join(dir, 'first');
    const inspect = (commit = REQUEST.commit) =>
      releaseFiles(join(dir, 'copy'), copy.config, commit);
    const first = releaseFiles(target, config, REQUEST.commit);
    expect(inspect()).toEqual(first);
    const before = uploads(() => {
      throw new Error('Unverified upload');
    });
    await expect(
      uploadPrebuilt(target, before, request(config), sha256('earlier'))
    ).rejects.toThrow('manifest changed');

    const module = join(worker, 'other.js');
    for (const path of [module, join(dist, '_headers'), config]) {
      fixture(target);
      const ports = uploads(() =>
        writeFileSync(
          path,
          path === config ? JSON.stringify({ build: 'new' }) : 'changed'
        )
      );
      await expect(
        uploadPrebuilt(target, ports, request(config), first.manifest)
      ).rejects.toThrow(/changed during upload|prebuilt Worker|web manifest/);
    }
    expect(() => inspect('c'.repeat(40))).toThrow('web manifest');
    const extra = join(copy.dist, 'unexpected.js');
    writeFileSync(extra, 'unlisted');
    expect(inspect).toThrow('web manifest');
    unlinkSync(extra);
    writeFileSync(join(copy.dist, 'web.js'), 'stale');
    expect(inspect).toThrow('web manifest');
    symlinkSync(join(worker, 'worker.js'), join(copy.dist, 'link'));
    expect(inspect).toThrow('regular');
  } finally {
    removeTree(dir);
  }
});

test('the build inventory is deterministic and refuses unhashed registry dependencies', () => {
  const local = ['@scope/local@workspace:product/play/local'];
  const dependency = [
    'pkg@1.0.0',
    '',
    {},
    `sha512-${Buffer.alloc(64, 1).toString('base64')}`,
  ];
  const lock = JSON.stringify({ packages: { z: local, a: dependency } });
  expect(releaseSbom(lock)).toBe(releaseSbom(lock));
  expect(JSON.parse(releaseSbom(lock))).toMatchObject({
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    components: [
      {
        name: 'pkg',
        version: '1.0.0',
        hashes: [{ alg: 'SHA-512', content: '01'.repeat(64) }],
      },
      { name: '@scope/local' },
    ],
  });
  expect(() =>
    releaseSbom(JSON.stringify({ packages: { pkg: ['pkg@1.0.0'] } }))
  ).toThrow('SHA-512');
});

test('integrity signs and verifies the exact main commit before production data and traffic', () => {
  const integrity = present(jobs['release-integrity'], 'release-integrity');
  const sign = integrity.steps.flatMap((step, i) =>
    step.uses?.startsWith('actions/attest@') ? [i] : []
  );
  const check = integrity.steps.findIndex((step) =>
    step.run?.includes('scripts/worker-deploy.ts')
  );
  const verify = integrity.steps.findIndex((step) =>
    step.run?.includes('gh attestation verify')
  );
  expect(check).toBeGreaterThan(0);
  expect(sign).toHaveLength(2);
  expect(Math.min(...sign)).toBeGreaterThan(check);
  expect(verify).toBeGreaterThan(Math.max(...sign));
  for (const flag of [
    '--source-ref refs/heads/main',
    '--source-digest "$GITHUB_SHA"',
    '--signer-workflow "$GITHUB_REPOSITORY/.github/workflows/deploy.yml"',
    '--deny-self-hosted-runners',
  ])
    expect(integrity.steps[verify]?.run).toContain(flag);
  const admission = integrity.steps.findIndex((step) =>
    step.run?.includes('factory%2Fartifact')
  );
  expect(admission).toBeGreaterThan(verify);
  expect(integrity.steps[admission]?.run).toContain('.external_id == $record');
  expect(integrity.steps[admission]?.env?.['RECORD_SHA256']).toBe(
    '${{ needs.release-build.outputs.record_sha256 }}'
  );
  for (const id of ['release-data', 'release-promote'])
    expect(jobs[id]?.needs).toContain('release-integrity');
});

test('a stale web bundle during the canary rolls back even when the API passes', async () => {
  const w = world({ relation: 'ahead' });
  const probes: string[] = [];
  const ports = {
    ...w.ports,
    probe: async (
      url: string,
      timeout: number,
      headers?: Readonly<Record<string, string>>
    ) => {
      if (!url.includes('artifact-provenance.json')) return true;
      probes.push(url);
      return healthy(url, timeout, headers, {
        send: async () => new Response('stale-web'),
        report: () => undefined,
      });
    },
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow(
    'failed canary (the new version was never reachable)'
  );
  expect(probes).toHaveLength(1);
  expect(probes[0]).toBe(
    `https://app.test/artifact-provenance.json?sha256=${REQUEST.manifest}`
  );
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.posts).toHaveLength(2);
  await expect(
    healthy(
      `https://app.test/artifact-provenance.json?sha256=${sha256('current-web')}`,
      1000,
      {},
      { send: async () => new Response('current-web'), report: () => undefined }
    )
  ).resolves.toBe(true);
});

test('readiness requires successful measured PostgreSQL checks and valid dependent observations', () => {
  const sql = { status: 'pass', observedValue: 10 };
  for (const checks of [
    { substitute: [sql] },
    { 'postgres:responseTime': [{ status: 'pass' }] },
    {
      'postgres:responseTime': [sql],
      'pubsub:responseTime': [{ ...sql, observedValue: -1 }],
    },
    {
      'postgres:responseTime': [sql],
      'pubsub:responseTime': [{ ...sql, observedValue: Infinity }],
    },
  ])
    expect(isReadinessBody({ status: 'pass', checks })).toBe(false);
});

test('a schedule write must be confirmed before promotion can succeed', async () => {
  const w = world({ relation: 'ahead', schedules: [] });
  const ports = {
    ...w.ports,
    call: async (...args: Parameters<typeof w.ports.call>) =>
      args[0] === 'GET' && args[1].endsWith('/schedules')
        ? { schedules: [] }
        : w.ports.call(...args),
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow('did not confirm');
  expect(w.puts).toHaveLength(1);
});

test('the time left at each traffic switch must still cover smoke tests and verified rollback', async () => {
  for (const phase of [0, 1]) {
    const w = world({ relation: 'ahead' });
    const ports = {
      ...w.ports,
      remainingMs: () =>
        w.posts.length === phase
          ? trafficWindowMs(phase === 0 ? REQUEST.canary : undefined) - 1
          : 200_000,
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow(
      'Insufficient release time'
    );
    expect(w.live()).toBe(OLD_VERSION);
    expect(w.posts).toHaveLength(phase === 0 ? 0 : 2);
    if (phase === 1)
      expect(w.posts[1]?.annotations['workers/message']).toMatch(/^rollback/);
  }
});

test('invalid clocks block canary and rejected health probes trigger verified recovery', async () => {
  const baseline = world({ relation: 'ahead' });
  await expect(
    promote({ ...baseline.ports, now: () => Number.NaN }, REQUEST)
  ).rejects.toThrow('healthy baseline');
  expect(baseline.posts).toEqual([]);
  for (const phase of [1, 2]) {
    const w = world({ relation: 'ahead' });
    const ports = {
      ...w.ports,
      probe: async () => {
        if (w.posts.length === phase) throw new Error('monitor offline');
        return true;
      },
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow(
      'recovery health checks passed'
    );
    expect(w.live()).toBe(OLD_VERSION);
    expect(w.posts).toHaveLength(phase + 1);
  }
});
