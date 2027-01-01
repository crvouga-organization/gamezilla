import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { PLACED_ROUND_STATUS } from '@apps/api/placed-schedule';
import { traceSampleRatioForEnv } from '@apps/api/telemetry-config';
import { present } from '@platform/assert-shared/present';
import {
  readWorkspaces,
  workspaceFiles,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { MAX_DATABASE_BYTES } from '@platform/observability-cli-shared/db-physical-hygiene';
import { PAGE_REPORTS_PER_MINUTE } from '@platform/observability-shared/telemetry-share';
import { readDeploymentProtection } from '@product/app-root-shared/env';
import {
  PRODUCTION_DATABASE_CONNECTIONS,
  PRODUCTION_DATABASE_TIER,
} from '@product/infra-cost-shared/infra-cost-assumptions';
import { FORECAST_PAGE_REPORTS_PER_MINUTE } from '@product/infra-cost-shared/infra-cost-forecast';
import {
  CLOUDFLARE_PLAN_USD,
  PLANETSCALE_TIERS,
} from '@product/infra-cost-shared/infra-cost-model';
import { MEASURED_COST_LIMITS } from '@product/infra-cost-shared/infra-cost-usage';
import { ENV_FILES } from '@product/infra-shared/envs';
import { GLOBAL } from '@product/infra-shared/global';
import type { Block } from '@product/infra-shared/hcl-ast';
import { evaluate } from '@product/infra-shared/hcl-eval';
import { parseConfig } from '@product/infra-shared/hcl-parse';
import { sourceFiles } from '@product/infra-shared/infra-source';
import { renderWranglerConfig } from '@product/infra-shared/wrangler';
import { NAMESPACE } from '@product/product-identity-shared/product-identity';
import { Glob } from 'bun';
import { COST_REPORT_FILE, costReportData } from '../scripts/cost-report-data';
import { isJsonRecord } from '../scripts/json-shape';
import {
  ARCHIVE_EPOCH_DAYS,
  ARCHIVE_EXPIRY_DAYS,
} from '../src/retained-assets';

const REPO = new URL('../../../', import.meta.url).pathname;
const TOFU = join(REPO, 'product/infrastructure/infra-shared/tofu/');
const text = (path: string) => Bun.file(path).text();
const production = present(ENV_FILES['prd'], 'production environment');

const PRICED_RESOURCES = new Set([
  'cloudflare_account_token',
  'cloudflare_hyperdrive_config',
  'cloudflare_r2_bucket',
  'cloudflare_r2_bucket_lifecycle',
  'cloudflare_ruleset',
  'cloudflare_workers_custom_domain',
  'planetscale_postgres_backup_policy',
  'planetscale_postgres_branch',
  'planetscale_postgres_branch_role',
  'random_password',
  'terraform_data',
]);
const FREE_PROVIDERS = ['github_'];

const PRICED_BINDINGS = new Set([
  'assets',
  'durable_objects',
  'hyperdrive',
  'observability',
  'ratelimits',
  'services',
]);
const UNBILLED_SETTINGS = new Set([
  'build',
  'compatibility_date',
  'compatibility_flags',
  'find_additional_modules',
  'main',
  'migrations',
  'name',
  'no_bundle',
  'placement',
  'preview_urls',
  'rules',
  'triggers',
  'vars',
  'workers_dev',
]);

async function productionConfig() {
  const committed: unknown = Bun.TOML.parse(
    await text(join(REPO, 'apps/stack/wrangler.toml'))
  );
  if (!isJsonRecord(committed)) throw new Error('wrangler.toml is not a table');
  return renderWranglerConfig(committed, production, { hyperdriveId: 'id' });
}

async function resources(): Promise<readonly Block[]> {
  const found: Block[] = [];
  for await (const file of new Glob('**/*.tf').scan(TOFU)) {
    if (file.includes('.terraform/')) continue;
    found.push(
      ...parseConfig(await text(TOFU + file)).blocks.filter(
        (block) => block.type === 'resource'
      )
    );
  }
  return found;
}

// regression: production-traces-never-sampled
test('the rendered production Worker samples one trace in a thousand', async () => {
  const vars = (await productionConfig())['vars'];
  if (!isJsonRecord(vars)) throw new Error('production vars are missing');
  const env = {
    DEPLOYMENT_ENVIRONMENT: String(vars['DEPLOYMENT_ENVIRONMENT']),
    DEPLOYMENT_PROTECTION: String(vars['DEPLOYMENT_PROTECTION']),
  };
  expect(readDeploymentProtection(env)).toBe('production');
  expect(traceSampleRatioForEnv(env)).toBe(0.001);
});

test('the platform tracer samples as sparsely as the Worker', async () => {
  expect((await productionConfig())['observability']).toMatchObject({
    traces: { head_sampling_rate: 0.001 },
  });
});

test('platform logs are sampled, so their bytes stay inside the included amount for longer', async () => {
  expect((await productionConfig())['observability']).toMatchObject({
    logs: { head_sampling_rate: 0.1 },
  });
});

test('the cost forecast prices the telemetry budget that pages are held to', () => {
  expect(FORECAST_PAGE_REPORTS_PER_MINUTE).toBe(PAGE_REPORTS_PER_MINUTE);
});

test('the review console shows the cost model as it is now (bun apps/stack/scripts/cost-report-data.ts)', async () => {
  expect(await Bun.file(REPO + COST_REPORT_FILE).json()).toEqual(
    JSON.parse(costReportData())
  );
});

test('production runs one scheduled trigger, at most once a minute', async () => {
  expect((await productionConfig())['triggers']).toEqual({
    crons: ['* * * * *'],
  });
});

test('the Worker uses only bindings the measured cost check prices', async () => {
  const unknown = Object.keys(await productionConfig()).filter(
    (key) => !PRICED_BINDINGS.has(key) && !UNBILLED_SETTINGS.has(key)
  );
  expect(unknown).toEqual([]);
});

test('infrastructure declares only resource types with a known price', async () => {
  const unknown = (await resources())
    .map((block) => present(block.labels[0], 'resource type'))
    .filter(
      (type) =>
        !PRICED_RESOURCES.has(type) &&
        !FREE_PROVIDERS.some((provider) => type.startsWith(provider))
    );
  expect(unknown).toEqual([]);
});

test('edge rate limiting stays on the free Cloudflare plan', async () => {
  const rulesets = parseConfig(
    await text(`${TOFU}modules/edge/main.tf`)
  ).blocks.filter(
    (block) =>
      block.type === 'resource' && block.labels[0] === 'cloudflare_ruleset'
  );
  expect(rulesets).toHaveLength(1);
  const ruleset = present(rulesets[0], 'cloudflare_ruleset');
  const ctx = {
    names: { var: { zone_id: 'zone-id' } },
    files: sourceFiles(new Map()),
  };
  expect(
    evaluate(present(ruleset.body.attributes.get('kind'), 'kind'), ctx)
  ).toBe('zone');
  expect(
    evaluate(present(ruleset.body.attributes.get('phase'), 'phase'), ctx)
  ).toBe('http_ratelimit');
  const rules = evaluate(
    present(ruleset.body.attributes.get('rules'), 'rules'),
    ctx
  );
  if (!Array.isArray(rules)) throw new Error('ruleset rules are not a list');
  expect(rules).toHaveLength(1);
  const rule = rules[0];
  if (!isJsonRecord(rule)) throw new Error('ruleset rule is not an object');
  expect(rule['action']).toBe('block');
  expect(rule['enabled']).toBe(true);
  expect(rule['ratelimit']).toEqual({
    characteristics: ['cf.colo.id', 'ip.src'],
    period: 10,
    requests_per_period: 300,
    mitigation_timeout: 10,
  });
});

test('the database stays on the plan the cost check prices', async () => {
  const database = await text(`${TOFU}modules/database/main.tf`);
  const sizes = [...database.matchAll(/cluster_size\s*=\s*"([^"]+)"/g)];
  expect(sizes.map((match) => match[1])).toEqual([PRODUCTION_DATABASE_TIER]);
  expect(
    PLANETSCALE_TIERS[PRODUCTION_DATABASE_TIER].monthlyFixedUsd +
      CLOUDFLARE_PLAN_USD +
      MEASURED_COST_LIMITS.monthlyOverageUsd
  ).toBeLessThanOrEqual(11);
});

test('growth is reported at half of what the database plan holds and serves', async () => {
  const plan = PLANETSCALE_TIERS[PRODUCTION_DATABASE_TIER];
  expect(MAX_DATABASE_BYTES).toBe((plan.includedStorageGb * 1_000_000_000) / 2);
  expect(await text(`${TOFU}modules/database/main.tf`)).toContain(
    `origin_connection_limit = ${String(PRODUCTION_DATABASE_CONNECTIONS)}`
  );
});

async function objectStoreLifecycle() {
  return present(
    parseConfig(await text(`${TOFU}modules/object-store/main.tf`)).blocks.find(
      (block) => block.labels[0] === 'cloudflare_r2_bucket_lifecycle'
    ),
    'object store lifecycle'
  );
}

test('only archived releases, sync blobs, and the telemetry archive expire, releases never while an old tab may need them', async () => {
  const lifecycle = await objectStoreLifecycle();
  const archive = `${GLOBAL.project}/release-assets/`;
  expect(archive).toBe(`${NAMESPACE}/release-assets/`);
  const syncBlobs = `${GLOBAL.project}/sync-blobs/`;
  const telemetry = `${GLOBAL.project}/telemetry/prd/`;
  const rules = evaluate(
    present(lifecycle.body.attributes.get('rules'), 'lifecycle rules'),
    {
      names: {
        var: {
          release_archive_prefix: archive,
          sync_blobs_prefix: syncBlobs,
          telemetry_archive_prefix: telemetry,
        },
      },
      files: sourceFiles(new Map()),
    }
  );
  if (!Array.isArray(rules)) throw new Error('lifecycle rules are not a list');
  const deleting = rules.filter(
    (rule) => isJsonRecord(rule) && 'delete_objects_transition' in rule
  );
  expect(deleting).toEqual([
    {
      id: 'expire-release-assets',
      enabled: true,
      conditions: { prefix: archive },
      delete_objects_transition: {
        condition: { type: 'Age', max_age: ARCHIVE_EXPIRY_DAYS * 86_400 },
      },
    },
    {
      id: 'expire-sync-blobs',
      enabled: true,
      conditions: { prefix: syncBlobs },
      delete_objects_transition: {
        condition: { type: 'Age', max_age: 30 * 86_400 },
      },
    },
    ...(
      [
        ['logs', 14],
        ['metrics', 7],
        ['metrics-hourly', 400],
        ['traces', 14],
      ] as const
    ).map(([signal, days]) => ({
      id: `expire-telemetry-${signal}`,
      enabled: true,
      conditions: { prefix: `${telemetry}${signal}/` },
      delete_objects_transition: {
        condition: { type: 'Age', max_age: days * 86_400 },
      },
    })),
  ]);
  expect(ARCHIVE_EXPIRY_DAYS - ARCHIVE_EPOCH_DAYS).toBeGreaterThanOrEqual(14);
});

test('nothing inside a Durable Object holds it awake on an interval', async () => {
  const timers: string[] = [];
  for (const directory of [
    'apps/api/src/',
    'platform/pubsub/pubsub-websocket-server/src/',
  ])
    for await (const file of new Glob('**/*.ts').scan(REPO + directory))
      if (/\bsetInterval\s*\(/.test(await text(REPO + directory + file)))
        timers.push(directory + file);
  expect(timers).toEqual([]);
});

test('only the scheduled round answers with the status its CPU is measured by', async () => {
  const answering: string[] = [];
  const status = new RegExp(
    `(?:status:\\s*|(?:body|json|text)\\([^)]*,\\s*)${String(PLACED_ROUND_STATUS)}\\b`
  );
  const workspaces = readWorkspaces(REPO).filter(
    (workspace) =>
      workspaceTier(workspace) !== 'apps' || workspace.path === 'apps/api'
  );
  const files = workspaceFiles(workspaces, '**/src/**/*.ts');
  expect(files.length).toBeGreaterThan(1_000);
  for (const file of files)
    if (status.test(await text(REPO + file))) answering.push(file);
  expect(answering).toEqual([]);
});
