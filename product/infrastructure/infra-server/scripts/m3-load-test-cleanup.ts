#!/usr/bin/env bun
// @io-wall-ok clock timers network process environment
import { join } from 'node:path';
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  type ListObjectsV2CommandOutput,
  S3Client,
} from '@aws-sdk/client-s3';
import { tofuLayout } from '@product/infra-server/tofu-layout';
import {
  fieldOf,
  isJsonRecord,
  list,
  parseShape,
  shape,
  text,
} from '@product/infra-server/wire-shape';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames, resourceNames } from '@product/infra-shared/naming';
import {
  authorization,
  branchReady,
  databaseOf,
  type ServiceToken,
} from '@product/infra-shared/planetscale-backups';
import {
  initArgs,
  outputArgs,
  type Target,
  tofuEnvironment,
} from '@product/infra-shared/tofu-command';
import { writeLine } from './cli-runtime';
import { fail, spawnTool, tofuInit } from './tofu-process';
import { writeResolvedVarFiles } from './tofu-var-files';
import { runWrangler } from './wrangler-cli';

const { paths: PATHS } = tofuLayout(join(import.meta.dirname, '..'));
const CF_API = 'https://api.cloudflare.com/client/v4';
const PS_API = 'https://api.planetscale.com/v1';
const TEST_SUFFIX = 'm3-load-test';
const MAX_DELETE_PAGES = 100;
const READY_DEADLINE_MS = 25 * 60 * 1000;
const READY_POLL_MS = 15_000;

export type TestTargets = {
  readonly accountId: string;
  readonly organization: string;
  readonly database: string;
  readonly branch: string;
  readonly workerName: string;
  readonly bucket: string;
  readonly hyperdriveName: string;
  readonly s3TokenName: string;
};

export type AbsenceCheckResult = {
  readonly resource: string;
  readonly name: string;
  readonly absent: boolean;
  readonly detail: string;
};

const cfEnvelope = shape({
  success: (v): v is boolean => typeof v === 'boolean',
  result: (v): v is unknown => v !== undefined,
});
const namedEntry = shape({ name: text });
const subdomainShape = shape({ subdomain: text });

export type FetchFn = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

function productionNames(): ReadonlySet<string> {
  const prd = ENV_FILES['prd'];
  if (prd === undefined) throw new Error('missing prd environment definition');
  const names = envResourceNames(prd);
  return new Set([
    names.worker,
    names.bucket,
    names.hyperdrive,
    names.s3_token,
    names.usage_token,
  ]);
}

export function assertIsolatedTargets(targets: TestTargets): void {
  const prod = productionNames();
  if (!targets.branch.startsWith(TEST_SUFFIX))
    throw new Error(
      `refusing non-test PlanetScale branch "${targets.branch}" (must start with ${TEST_SUFFIX})`
    );
  for (const [label, value] of [
    ['workerName', targets.workerName],
    ['bucket', targets.bucket],
    ['hyperdriveName', targets.hyperdriveName],
    ['s3TokenName', targets.s3TokenName],
  ] as const) {
    if (!value.includes(TEST_SUFFIX))
      throw new Error(
        `refusing non-test ${label} "${value}" (must contain ${TEST_SUFFIX})`
      );
    if (prod.has(value))
      throw new Error(`refusing ${label} "${value}": matches production`);
  }
}

export function resolveTestTargets(suffix: string = TEST_SUFFIX): TestTargets {
  const prd = ENV_FILES['prd'];
  if (prd === undefined) throw new Error('missing prd environment definition');
  const db = databaseOf(prd);
  const project = db.database.slice(0, -`-${prd.suffix}`.length);
  const names = resourceNames(project, suffix);
  const targets: TestTargets = {
    accountId: prd.cloudflare.account_id,
    organization: db.organization,
    database: db.database,
    branch: suffix,
    workerName: `${project}-${suffix}`,
    bucket: names.bucket,
    hyperdriveName: names.hyperdrive,
    s3TokenName: names.s3_token,
  };
  assertIsolatedTargets(targets);
  return targets;
}

export function formatAbsenceTable(
  checks: readonly AbsenceCheckResult[]
): string {
  return [
    '### M3 load-test resource absence check',
    '',
    '| Resource | Name | State | Detail |',
    '| --- | --- | --- | --- |',
    ...checks.map(
      (check) =>
        `| ${check.resource} | \`${check.name}\` | ${check.absent ? 'absent' : 'PRESENT/ERROR'} | ${check.detail} |`
    ),
    '',
  ].join('\n');
}

function required(name: string): string {
  const value = process.env[name]?.trim() ?? '';
  if (value.length === 0) fail(`missing required env var ${name}`);
  return value;
}

async function readCfListNames(
  fetchFn: FetchFn,
  url: string,
  cfToken: string,
  label: string
): Promise<readonly string[]> {
  const res = await fetchFn(url, {
    headers: {
      Authorization: `Bearer ${cfToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`${label} returned HTTP ${String(res.status)}`);
  const body = parseShape(cfEnvelope, await res.json(), label);
  if (!body.success) throw new Error(`${label} returned success=false`);
  return parseShape(list(namedEntry), body.result, `${label} result`).map(
    (entry) => entry.name
  );
}

async function checkHttpAbsent(
  fetchFn: FetchFn,
  input: {
    readonly resource: string;
    readonly name: string;
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
  }
): Promise<AbsenceCheckResult> {
  const res = await fetchFn(input.url, { headers: input.headers });
  await res.body?.cancel();
  if (res.status === 404)
    return {
      resource: input.resource,
      name: input.name,
      absent: true,
      detail: 'HTTP 404 (not found)',
    };
  if (res.ok)
    return {
      resource: input.resource,
      name: input.name,
      absent: false,
      detail: `HTTP ${String(res.status)} (still exists)`,
    };
  return {
    resource: input.resource,
    name: input.name,
    absent: false,
    detail: `HTTP ${String(res.status)} (verification error — not confirmed absent)`,
  };
}

async function checkListAbsent(
  fetchFn: FetchFn,
  input: {
    readonly resource: string;
    readonly name: string;
    readonly url: string;
    readonly cfToken: string;
  }
): Promise<AbsenceCheckResult> {
  try {
    const names = await readCfListNames(
      fetchFn,
      input.url,
      input.cfToken,
      input.resource
    );
    const matching = names.filter((n) => n === input.name);
    return matching.length === 0
      ? {
          resource: input.resource,
          name: input.name,
          absent: true,
          detail: `0 matches across ${String(names.length)} listed`,
        }
      : {
          resource: input.resource,
          name: input.name,
          absent: false,
          detail: `${String(matching.length)} matching resource still exists`,
        };
  } catch (error) {
    return {
      resource: input.resource,
      name: input.name,
      absent: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function verifyTestResourcesAbsent(
  fetchFn: FetchFn,
  targets: TestTargets,
  creds: {
    readonly cfToken: string;
    readonly psToken: ServiceToken;
  }
): Promise<readonly AbsenceCheckResult[]> {
  assertIsolatedTargets(targets);
  const cfHeaders = {
    Authorization: `Bearer ${creds.cfToken}`,
    Accept: 'application/json',
  };
  const psHeaders = {
    Authorization: authorization(creds.psToken),
    Accept: 'application/json',
  };
  const part = encodeURIComponent;
  const accountBase = `${CF_API}/accounts/${part(targets.accountId)}`;
  return Promise.all([
    checkHttpAbsent(fetchFn, {
      resource: 'PlanetScale branch',
      name: `${targets.database}/${targets.branch}`,
      url: `${PS_API}/organizations/${part(targets.organization)}/databases/${part(targets.database)}/branches/${part(targets.branch)}`,
      headers: psHeaders,
    }),
    checkHttpAbsent(fetchFn, {
      resource: 'Cloudflare Worker',
      name: targets.workerName,
      url: `${accountBase}/workers/scripts/${part(targets.workerName)}`,
      headers: cfHeaders,
    }),
    checkListAbsent(fetchFn, {
      resource: 'Cloudflare Hyperdrive config',
      name: targets.hyperdriveName,
      url: `${accountBase}/hyperdrive/configs`,
      cfToken: creds.cfToken,
    }),
  ]);
}

async function readStackOutputs(): Promise<Record<string, unknown>> {
  const env = process.env['SECRETS_ENV']?.trim() || 'prd';
  const target: Target = { stack: 'm3-load-test', env };
  writeResolvedVarFiles(PATHS);
  const { env: toolEnv, missing } = tofuEnvironment(process.env, PATHS, target);
  if (missing.length > 0) fail(`missing secrets: ${missing.join(', ')}`);
  if ((await tofuInit(initArgs(PATHS, target), toolEnv)) !== 0)
    fail('m3-load-test: tofu init failed');
  const shown = spawnTool('tofu', outputArgs(PATHS, target), {
    env: toolEnv,
    capture: true,
  });
  if (shown.status !== 0)
    fail(`m3-load-test: tofu output failed: ${shown.stderr}`);
  return parseShape(isJsonRecord, JSON.parse(shown.stdout), 'tofu outputs');
}

function optionalOutputString(
  raw: Record<string, unknown>,
  key: string
): string | null {
  const entry = raw[key];
  if (entry === undefined) return null;
  const value = fieldOf(entry, 'value');
  return typeof value === 'string' && value.length > 0 ? value : null;
}

async function emptyTestBucket(input: {
  readonly bucket: string;
  readonly endpoint: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}): Promise<number> {
  if (!input.bucket.includes(TEST_SUFFIX))
    throw new Error(`refusing to empty non-test bucket "${input.bucket}"`);
  const client = new S3Client({
    region: input.region,
    endpoint: input.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: input.accessKeyId,
      secretAccessKey: input.secretAccessKey,
    },
  });
  let deleted = 0;
  let token: string | undefined;
  try {
    for (let page = 0; page < MAX_DELETE_PAGES; page += 1) {
      let listed: ListObjectsV2CommandOutput;
      try {
        listed = await client.send(
          new ListObjectsV2Command({
            Bucket: input.bucket,
            ContinuationToken: token,
          })
        );
      } catch (error) {
        if (error instanceof Error && error.name === 'NoSuchBucket')
          return deleted;
        throw error;
      }
      const keys = (listed.Contents ?? []).flatMap((obj) =>
        obj.Key === undefined ? [] : [{ Key: obj.Key }]
      );
      if (keys.length > 0) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: input.bucket,
            Delete: { Objects: keys, Quiet: true },
          })
        );
        deleted += keys.length;
      }
      if (!listed.IsTruncated || listed.NextContinuationToken === undefined)
        return deleted;
      token = listed.NextContinuationToken;
    }
    throw new Error(
      `exceeded ${String(MAX_DELETE_PAGES)} pages emptying bucket`
    );
  } finally {
    client.destroy();
  }
}

async function runPreflight(): Promise<void> {
  const targets = resolveTestTargets(
    process.env['M3_TEST_SUFFIX']?.trim() || TEST_SUFFIX
  );
  const cfToken = required('CLOUDFLARE_API_TOKEN');
  const psToken: ServiceToken = {
    id: required('PLANETSCALE_SERVICE_TOKEN_ID'),
    token: required('PLANETSCALE_SERVICE_TOKEN'),
  };
  const part = encodeURIComponent;
  const subRes = await fetch(
    `${CF_API}/accounts/${part(targets.accountId)}/workers/subdomain`,
    { headers: { Authorization: `Bearer ${cfToken}` } }
  );
  if (!subRes.ok)
    fail(
      `preflight: Cloudflare workers.dev subdomain check returned HTTP ${String(subRes.status)} — a workers.dev subdomain must exist before deploying ${targets.workerName}`
    );
  const subBody = parseShape(cfEnvelope, await subRes.json(), 'subdomain');
  const subdomain = parseShape(
    subdomainShape,
    subBody.result,
    'subdomain result'
  );
  if (subdomain.subdomain.length === 0)
    fail(
      'preflight: Cloudflare account has no workers.dev subdomain configured'
    );
  const mainReady = await branchReady({
    fetch,
    token: psToken,
    at: { organization: targets.organization, database: targets.database },
    branch: 'main',
  });
  if (!mainReady)
    fail(`preflight: parent branch ${targets.database}/main is not ready`);
  const checks = await verifyTestResourcesAbsent(fetch, targets, {
    cfToken,
    psToken,
  });
  writeLine(formatAbsenceTable(checks));
  if (checks.some((c) => !c.absent))
    fail('preflight: existing m3-load-test resources found; aborting cleanly');
  writeLine(`preflight: workers.dev subdomain=${subdomain.subdomain}`);
}

async function runWaitReady(): Promise<void> {
  const targets = resolveTestTargets(
    process.env['M3_TEST_SUFFIX']?.trim() || TEST_SUFFIX
  );
  const token: ServiceToken = {
    id: required('PLANETSCALE_SERVICE_TOKEN_ID'),
    token: required('PLANETSCALE_SERVICE_TOKEN'),
  };
  const deadline = Date.now() + READY_DEADLINE_MS;
  while (Date.now() <= deadline) {
    const ready = await branchReady({
      fetch,
      token,
      at: { organization: targets.organization, database: targets.database },
      branch: targets.branch,
    }).catch((err: unknown) => {
      console.error(`[m3] waiting for branch: ${String(err)}`);
      return false;
    });
    if (ready) {
      writeLine(`[m3] ${targets.database}/${targets.branch} is ready`);
      return;
    }
    await Bun.sleep(READY_POLL_MS);
  }
  fail(`[m3] ${targets.branch} did not become ready before deadline`);
}

async function runPrepareDestroy(): Promise<void> {
  const targets = resolveTestTargets(
    process.env['M3_TEST_SUFFIX']?.trim() || TEST_SUFFIX
  );
  const cfToken = required('CLOUDFLARE_API_TOKEN');
  const deletedWorker = await runWrangler(
    targets.accountId,
    ['delete', '--name', targets.workerName, '--force'],
    { ...process.env, CLOUDFLARE_API_TOKEN: cfToken }
  );
  const missingWorker =
    deletedWorker.exitCode !== 0 &&
    /not found|10007|does not exist/i.test(
      `${deletedWorker.stdout}${deletedWorker.stderr}`
    );
  if (deletedWorker.exitCode !== 0 && !missingWorker)
    fail(`failed deleting test worker ${targets.workerName}`);
  writeLine(
    `[m3] test worker ${targets.workerName}: ${missingWorker ? 'already absent' : 'deleted'}`
  );
  const raw = await readStackOutputs();
  const bucket = optionalOutputString(raw, 'bucket');
  const endpoint = optionalOutputString(raw, 's3_endpoint');
  const region = optionalOutputString(raw, 's3_region') ?? 'auto';
  const accessKeyId = optionalOutputString(raw, 's3_access_key_id');
  const secretAccessKey = optionalOutputString(raw, 's3_secret_access_key');
  if (bucket && endpoint && accessKeyId && secretAccessKey) {
    const count = await emptyTestBucket({
      bucket,
      endpoint,
      region,
      accessKeyId,
      secretAccessKey,
    });
    writeLine(`[m3] emptied ${String(count)} object(s) from ${bucket}`);
  } else {
    writeLine('[m3] no active S3 outputs found; skipping bucket empty');
  }
}

async function runVerifyAbsent(): Promise<void> {
  const targets = resolveTestTargets(
    process.env['M3_TEST_SUFFIX']?.trim() || TEST_SUFFIX
  );
  const cfToken = required('CLOUDFLARE_API_TOKEN');
  const psToken: ServiceToken = {
    id: required('PLANETSCALE_SERVICE_TOKEN_ID'),
    token: required('PLANETSCALE_SERVICE_TOKEN'),
  };
  const checks = await verifyTestResourcesAbsent(fetch, targets, {
    cfToken,
    psToken,
  });
  writeLine(formatAbsenceTable(checks));
  if (checks.some((check) => !check.absent))
    fail(
      'one or more M3 load-test resources still exist or could not be verified absent'
    );
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === 'preflight') return runPreflight();
  if (command === 'wait-ready') return runWaitReady();
  if (command === 'prepare-destroy') return runPrepareDestroy();
  if (command === 'verify-absent') return runVerifyAbsent();
  fail(
    'usage: m3-load-test-cleanup.ts <preflight|wait-ready|prepare-destroy|verify-absent>'
  );
}

if (import.meta.main) await main();
