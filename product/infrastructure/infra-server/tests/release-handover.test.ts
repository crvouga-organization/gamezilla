import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isReadinessBody } from '@product/infra-server/canary';
import {
  artifactDigest,
  sha256,
  verifiedUpload,
} from '@product/infra-server/cloudflare-wire';
import { promote } from '@product/infra-server/promote';
import {
  buildEvidence,
  releaseFiles,
  releaseSbom,
  uploadPrebuilt,
  verifyBuildEvidence,
  verifyReleaseWeb,
} from '@product/infra-server/worker-deploy';
import type { ReleasePorts } from '@product/infra-server/worker-release';
import { exerciseRecovery as recover } from './promotion-world';
import { NEW_VERSION, OLD_VERSION, REQUEST, world } from './promotion-world.ts';
import { workflowJobs } from './workflow-jobs.ts';

const jobs = workflowJobs('deploy-web.yml');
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
  expect(Object.keys(build.outputs ?? {})).toEqual([
    'data_sha256',
    'artifact_id',
    'record_sha256',
  ]);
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
    log: () => undefined,
  };
}

function request(config: string) {
  return {
    config,
    workerName: REQUEST.workerName,
    message: REQUEST.commit,
  };
}

test('the immutable upload reaches full traffic before independent recovery', async () => {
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
      request(config)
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
    expect(sbom).toBe(
      releaseSbom(readFileSync(join(root, 'bun.lock'), 'utf8'))
    );
    const verified = verifiedUpload(bytes, sha256(bytes), REQUEST.commit);
    const w = world({
      relation: 'ahead',
      healthy: (version) => version !== NEW_VERSION,
    });
    const { ports } = w;
    await expect(
      promote(ports, { ...REQUEST, ...verified })
    ).resolves.toMatchObject({ kind: 'promoted' });
    expect(w.live()).toBe(NEW_VERSION);
    await expect(
      recover({ ...REQUEST, ports, call: ports.call })
    ).resolves.toMatchObject({ action: 'rolled-back' });
    expect(
      w.posts.map((post) => post.versions.map((v) => v.percentage))
    ).toEqual([[100], [100]]);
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
    const { worker, config } = fixture(join(dir, 'first'));
    const copy = fixture(join(dir, 'copy'));
    const target = join(dir, 'first');
    const inspect = (commit = REQUEST.commit) =>
      releaseFiles(join(dir, 'copy'), copy.config, commit);
    const first = releaseFiles(target, config, REQUEST.commit);
    expect(inspect()).toEqual(first);
    const module = join(worker, 'other.js');
    writeFileSync(module, 'changed');
    expect(releaseFiles(target, config, REQUEST.commit).worker).not.toBe(
      first.worker
    );
    writeFileSync(config, JSON.stringify({ build: 'new' }));
    expect(() => releaseFiles(target, config, REQUEST.commit)).toThrow(
      'prebuilt Worker'
    );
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

test('independent integrity signs the upload record and verifies its attestation', () => {
  const integrity = present(
    workflowJobs('verify-release-integrity.yml')['release-integrity'],
    'release-integrity'
  );
  expect(
    integrity.steps.filter((step) => step.uses?.startsWith('actions/attest@'))
  ).toHaveLength(2);
  expect(
    integrity.steps.some((step) => step.run?.includes('gh attestation verify'))
  ).toBe(true);
  expect(jobs['release-promote']?.needs).toBe('release-build');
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

test('an interrupted promotion still verifies the immutable uploaded artifact', () => {
  const observers = workflowJobs('verify-release-integrity.yml');
  const candidate = present(observers['candidate'], 'candidate');
  expect(candidate.if).not.toContain('conclusion');
  for (const id of ['release-integrity', 'bundle']) {
    const job = present(observers[id], id);
    expect(job.needs).toBe('candidate');
    expect(job.if).toBe("needs.candidate.outputs.artifact != ''");
    const download = job.steps.find((step) =>
      step.uses?.startsWith('actions/download-artifact@')
    );
    expect(download?.with?.['artifact-ids']).toBe(
      '${{ needs.candidate.outputs.artifact }}'
    );
  }
  const recovery = present(
    workflowJobs('repair-production.yml')['recovery'],
    'recovery'
  );
  expect(
    recovery.steps.find((step) =>
      step.uses?.startsWith('actions/download-artifact@')
    )?.with?.['artifact-ids']
  ).toBe('${{ steps.evidence.outputs.artifact }}');
});

test('an API-only deploy keeps verifiable original web provenance tied to its own handoff', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-source-'));
  try {
    const { config } = fixture(dir);
    const files = releaseFiles(dir, config, REQUEST.commit);
    const commit = 'c'.repeat(40);
    const web = {
      commit: REQUEST.commit,
      input: sha256('web'),
      digest: files.assets,
    };
    const api = { commit, input: sha256('api'), digest: files.worker };
    const record = (components: unknown) =>
      Buffer.from(
        JSON.stringify({
          components,
          message: commit,
          files,
          materials,
          artifact: artifactDigest(files),
          previous: OLD_VERSION,
          upload: { mode: 'version', versionId: NEW_VERSION },
        })
      );
    const bytes = record({ web, api });
    expect(verifiedUpload(bytes, sha256(bytes), commit).manifest).toBe(
      files.manifest
    );
    expect(verifyReleaseWeb(dir, commit, bytes)).toBe(REQUEST.commit);
    expect(() => verifyReleaseWeb(dir, REQUEST.commit, bytes)).toThrow(
      'Wrong deployment'
    );
    expect(() =>
      verifyReleaseWeb(dir, commit, record({ api, web: { ...web, commit } }))
    ).toThrow('web manifest');
    const swapped = record({ web: api, api: web });
    expect(() => verifiedUpload(swapped, sha256(swapped), commit)).toThrow(
      'component provenance'
    );
  } finally {
    removeTree(dir);
  }
});
